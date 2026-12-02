import { fail } from '@sveltejs/kit';
import { message, setError, superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { addressAccepted } from './browser-origin.ts';
import { otherProcessRuns } from './processes.ts';
import { logger } from '#lib/server/logger.ts';
import {
	instanceSettingsSchema,
	type InstanceSettingsInput,
	type SettingsMessage
} from '#lib/schemas/instance.ts';
import type { EditableSetting } from '../../../../scripts/settings-file.ts';
import {
	BOOT_ID,
	hasProviderSecret,
	hasSmtpPassword,
	pinnedSettings,
	providerSecretFor,
	restartSoon,
	runningSettings,
	saveSettings,
	sendTestEmail,
	settingsCapabilities,
	smtpPasswordFor,
	type SettingsGroup
} from './settings.ts';

type Field = keyof InstanceSettingsInput;

/** The form fields each pinned environment variable fixes. */
const FIELDS: Record<EditableSetting, Field[]> = {
	ORIGIN: ['origin'],
	PUBLIC_APP_NAME: ['appName'],
	SIGNUPS: ['signups'],
	SIGNUP_ALLOW: ['signupAllow'],
	TEAM_CREATION: ['teamCreation'],
	SMTP_HOST: ['mail', 'smtpHost'],
	SMTP_PORT: ['smtpPort'],
	SMTP_SECURE: ['smtpSecurity'],
	SMTP_USER: ['smtpUser'],
	SMTP_PASS: ['smtpPass'],
	MAIL_FROM: ['mailFrom'],
	OIDC_ISSUER: ['signInProvider', 'oidcIssuer'],
	OIDC_NAME: ['oidcName'],
	OIDC_CLIENT_ID: ['signInProvider', 'oidcClientId'],
	OIDC_CLIENT_SECRET: ['oidcClientSecret']
};

const pinnedFields: Field[] = pinnedSettings.flatMap((key) => FIELDS[key]);

/** What the settings form needs, with `overrides` for values that are not chosen yet. */
export async function settingsFormData(overrides: Partial<InstanceSettingsInput> = {}) {
	const values = { ...runningSettings(), ...overrides };
	for (const field of pinnedFields) Object.assign(values, { [field]: runningSettings()[field] });
	return {
		form: await superValidate(values, zod4(instanceSettingsSchema), { errors: false }),
		pinned: pinnedFields,
		/** The address this process runs at: a different one in the form needs proof. */
		runningOrigin: runningSettings().origin,
		...settingsCapabilities,
		hasSmtpPassword,
		hasProviderSecret
	};
}

/** The posted form, with pinned fields put back to their running values. */
async function postedForm(request: Request) {
	const data = await request.formData();
	const running = runningSettings();
	for (const field of pinnedFields) data.set(field, String(running[field]));
	return superValidate(data, zod4(instanceSettingsSchema));
}

/**
 * Saves the posted settings. When they differ from the running ones the app restarts, and
 * the page waits for the new process before it opens `nextUrl(origin)`.
 */
export async function saveSettingsAction(
	request: Request,
	nextUrl: (origin: string) => string,
	/** False when the admin's sign-in is not recent enough (fresh-sign-in.ts): nothing is saved. */
	freshSignIn = true,
	/**
	 * Called right after the file is saved and before the restart is scheduled, with the groups
	 * of settings this save changed (the Admin tab's log row). It never fails the save.
	 */
	record?: (groups: SettingsGroup[]) => Promise<void>
) {
	const form = await postedForm(request);
	if (!freshSignIn) {
		form.data.smtpPass = '';
		form.data.oidcClientSecret = '';
		form.data.originProof = '';
		const again: SettingsMessage = { kind: 'sign-in-again' };
		return { saved: false, response: message(form, again, { status: 403 }) } as const;
	}
	if (!form.valid) return { saved: false, response: fail(400, { form }) } as const;
	if (!settingsCapabilities.canSave) {
		const notSavable: SettingsMessage = { kind: 'not-savable' };
		return { saved: false, response: message(form, notSavable, { status: 409 }) } as const;
	}
	// The file and the restart belong to this process only, so another process would keep the
	// old settings.
	if (await otherProcessRuns()) {
		form.data.smtpPass = '';
		form.data.oidcClientSecret = '';
		form.data.originProof = '';
		const others: SettingsMessage = { kind: 'other-processes' };
		return { saved: false, response: message(form, others, { status: 409 }) } as const;
	}
	if (form.data.mail === 'smtp' && !pinnedSettings.includes('SMTP_PASS')) {
		// The saved password is not sent to a different server, port or user.
		if (smtpPasswordFor(form.data).missing) {
			return { saved: false, response: passwordRequired(form) } as const;
		}
	}
	if (form.data.signInProvider !== 'off' && !pinnedSettings.includes('OIDC_CLIENT_SECRET')) {
		// The saved secret is not sent to a different provider or client.
		if (providerSecretFor(form.data).missing) {
			form.data.originProof = '';
			const failed = setError(form, 'oidcClientSecret', 'secret_required', { status: 400 });
			return { saved: false, response: failed } as const;
		}
	}
	if (
		!addressAccepted(form.data.origin, runningSettings().origin, form.data.originProof, BOOT_ID)
	) {
		const unverified: SettingsMessage = { kind: 'address-unverified' };
		return { saved: false, response: message(form, unverified, { status: 400 }) } as const;
	}
	const { changed, groups } = saveSettings(form.data);
	// The settings live in a file, not the database, so the log row follows the save; a failed
	// insert is logged as an error and does not undo the save.
	await record?.(groups).catch((err: unknown) =>
		logger.error({ err }, 'admin log row for the saved settings not written')
	);
	form.data.smtpPass = '';
	form.data.oidcClientSecret = '';
	form.data.originProof = '';
	let result: SettingsMessage = { kind: 'saved' };
	if (changed) {
		result = restartSoon()
			? { kind: 'restarting', boot: BOOT_ID, next: nextUrl(new URL(form.data.origin).origin) }
			: { kind: 'restart-by-hand' };
	}
	return { saved: true, changed, response: message(form, result) } as const;
}

function passwordRequired(form: Awaited<ReturnType<typeof postedForm>>) {
	form.data.originProof = '';
	return setError(form, 'smtpPass', 'password_required', { status: 400 });
}

export async function testEmailAction(
	request: Request,
	/** False when the admin's sign-in is not recent enough: nothing is sent. */
	freshSignIn = true
) {
	const form = await postedForm(request);
	if (!freshSignIn) {
		form.data.smtpPass = '';
		form.data.oidcClientSecret = '';
		return message(form, { kind: 'sign-in-again' } satisfies SettingsMessage, { status: 403 });
	}
	if (!form.valid) return fail(400, { form });
	if (form.data.mail === 'smtp' && smtpPasswordFor(form.data).missing) {
		return passwordRequired(form);
	}
	if (form.data.mail !== 'smtp' || !form.data.testTo) {
		return message(form, { kind: 'test-needs-address' } satisfies SettingsMessage, {
			status: 400
		});
	}
	try {
		await sendTestEmail(form.data, form.data.testTo);
	} catch (err) {
		logger.warn({ err }, 'test email failed');
		const reason = err instanceof Error ? err.message : String(err);
		return message(form, { kind: 'test-failed', reason } satisfies SettingsMessage, {
			status: 502
		});
	}
	return message(form, { kind: 'test-sent', to: form.data.testTo } satisfies SettingsMessage);
}
