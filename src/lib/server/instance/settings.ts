import { randomUUID } from 'node:crypto';
import nodemailer from 'nodemailer';
import {
	MAIL_FROM,
	OIDC_CLIENT_ID,
	OIDC_CLIENT_SECRET,
	OIDC_ISSUER,
	OIDC_NAME,
	ORIGIN,
	SETTINGS_FILE,
	SETTINGS_FROM_ENV,
	SETTINGS_RESTART,
	SIGNUP_ALLOW,
	SMTP_HOST,
	SMTP_PASS,
	SMTP_PORT,
	SMTP_SECURE,
	SMTP_USER,
	TEAM_CREATION
} from '$app/env/private';
import { PUBLIC_APP_NAME } from '$app/env/public';
import { logger } from '#lib/server/logger.ts';
import { within } from '#lib/server/within.ts';
import { forgetProcess, RESTART_FORGET_WAIT_MS } from './processes.ts';
import { m } from '#lib/paraglide/messages.js';
import { parseAllowList, type InstanceSettingsInput } from '#lib/schemas/instance.ts';
import {
	EDITABLE_SETTINGS,
	RESTART_EXIT_CODE,
	readSettingsFile,
	writeSettingsFile,
	type EditableSetting
} from '../../../../scripts/settings-file.ts';
import { smtpTransportOptions } from '#lib/server/smtp-transport.ts';
import { resolveSmtpPassword } from './smtp-password.ts';
import { resolveProviderSecret } from './provider-secret.ts';
import { signInProvider } from '#lib/server/sign-in/provider.ts';
import { GOOGLE_ISSUER } from '#lib/sign-in-provider.ts';
import { configuredSignupMode as signupMode } from './signups.ts';

/** Changes on every start, so a page waiting for a restart can tell the new process. */
export const BOOT_ID = randomUUID();

/** Settings fixed by the environment, which the app shows read-only and never saves. */
export const pinnedSettings: EditableSetting[] = (SETTINGS_FROM_ENV ?? '')
	.split(',')
	.filter((key): key is EditableSetting => (EDITABLE_SETTINGS as readonly string[]).includes(key));

/** Whether this process can save settings and start again with them. */
export const settingsCapabilities = {
	canSave: Boolean(SETTINGS_FILE),
	canRestart: SETTINGS_RESTART
};

/** The settings this process runs with, as the settings form shows them. */
export function runningSettings(): InstanceSettingsInput {
	return {
		appName: PUBLIC_APP_NAME,
		origin: new URL(ORIGIN).origin,
		signups: signupMode(),
		signupAllow: parseAllowList(SIGNUP_ALLOW).join(', '),
		teamCreation: TEAM_CREATION,
		mail: SMTP_HOST ? 'smtp' : 'log',
		smtpHost: SMTP_HOST ?? '',
		smtpPort: SMTP_PORT,
		smtpSecurity: SMTP_SECURE ? 'tls' : 'starttls',
		smtpUser: SMTP_USER ?? '',
		smtpPass: '',
		originProof: '',
		mailFrom: MAIL_FROM,
		testTo: '',
		signInProvider: signInProvider?.id ?? 'off',
		oidcIssuer: signInProvider?.id === 'oidc' ? signInProvider.issuer : '',
		oidcName: signInProvider?.id === 'oidc' ? (OIDC_NAME ?? '') : '',
		oidcClientId: signInProvider?.clientId ?? '',
		oidcClientSecret: ''
	};
}

export const hasSmtpPassword = Boolean(SMTP_PASS);
export const hasProviderSecret = Boolean(signInProvider?.clientSecret);

/** The client secret for the provider in the form, and whether the person must type it. */
export function providerSecretFor(input: InstanceSettingsInput): {
	secret: string;
	missing: boolean;
} {
	return resolveProviderSecret(
		input.oidcClientSecret,
		{
			issuer: input.signInProvider === 'google' ? GOOGLE_ISSUER : input.oidcIssuer,
			clientId: input.oidcClientId
		},
		{
			issuer: signInProvider?.issuer ?? '',
			clientId: signInProvider?.clientId ?? '',
			secret: signInProvider?.clientSecret ?? ''
		}
	);
}

/** Whether a setting was ever saved (or pinned), as opposed to running on its default. */
export function settingIsChosen(key: EditableSetting): boolean {
	if (pinnedSettings.includes(key)) return true;
	return SETTINGS_FILE ? key in readSettingsFile(SETTINGS_FILE) : false;
}

/** The SMTP password for the form's account, and whether the person must type it again. */
export function smtpPasswordFor(input: InstanceSettingsInput): {
	password: string;
	missing: boolean;
} {
	return resolveSmtpPassword(
		input.smtpPass,
		{ host: input.smtpHost, port: input.smtpPort, user: input.smtpUser },
		{ host: SMTP_HOST ?? '', port: SMTP_PORT, user: SMTP_USER ?? '', password: SMTP_PASS ?? '' }
	);
}

function asEnvironment(input: InstanceSettingsInput): Record<EditableSetting, string> {
	const smtp = input.mail === 'smtp';
	const provider = input.signInProvider !== 'off';
	return {
		ORIGIN: new URL(input.origin).origin,
		PUBLIC_APP_NAME: input.appName,
		SIGNUPS: input.signups,
		SIGNUP_ALLOW: parseAllowList(input.signupAllow).join(', '),
		TEAM_CREATION: input.teamCreation,
		// An empty host is personal-use mode: emails go to the server log.
		SMTP_HOST: smtp ? input.smtpHost : '',
		SMTP_PORT: String(input.smtpPort),
		SMTP_SECURE: String(smtp && input.smtpSecurity === 'tls'),
		SMTP_USER: smtp ? input.smtpUser : '',
		SMTP_PASS: smtp ? smtpPasswordFor(input).password : '',
		MAIL_FROM: smtp ? input.mailFrom : MAIL_FROM,
		// Empty turns sign-in with a provider off; an empty issuer is Google.
		OIDC_ISSUER: input.signInProvider === 'oidc' ? input.oidcIssuer : '',
		OIDC_NAME: input.signInProvider === 'oidc' ? input.oidcName : '',
		OIDC_CLIENT_ID: provider ? input.oidcClientId : '',
		OIDC_CLIENT_SECRET: provider ? providerSecretFor(input).secret : ''
	};
}

function runningEnvironment(): Record<EditableSetting, string> {
	return {
		ORIGIN: new URL(ORIGIN).origin,
		PUBLIC_APP_NAME,
		SIGNUPS: signupMode(),
		SIGNUP_ALLOW: parseAllowList(SIGNUP_ALLOW).join(', '),
		TEAM_CREATION,
		SMTP_HOST: SMTP_HOST ?? '',
		SMTP_PORT: String(SMTP_PORT),
		SMTP_SECURE: String(SMTP_SECURE),
		SMTP_USER: SMTP_USER ?? '',
		SMTP_PASS: SMTP_PASS ?? '',
		MAIL_FROM,
		OIDC_ISSUER: OIDC_ISSUER ?? '',
		OIDC_NAME: OIDC_NAME ?? '',
		OIDC_CLIENT_ID: OIDC_CLIENT_ID ?? '',
		OIDC_CLIENT_SECRET: OIDC_CLIENT_SECRET ?? ''
	};
}

export class SettingsNotSavable extends Error {}

/** The group of settings each saved value belongs to, as the admin log names what changed. */
export type SettingsGroup = 'address' | 'name' | 'signups' | 'teams' | 'smtp' | 'provider';

const SETTINGS_GROUP: Record<EditableSetting, SettingsGroup> = {
	ORIGIN: 'address',
	PUBLIC_APP_NAME: 'name',
	SIGNUPS: 'signups',
	SIGNUP_ALLOW: 'signups',
	TEAM_CREATION: 'teams',
	SMTP_HOST: 'smtp',
	SMTP_PORT: 'smtp',
	SMTP_SECURE: 'smtp',
	SMTP_USER: 'smtp',
	SMTP_PASS: 'smtp',
	MAIL_FROM: 'smtp',
	OIDC_ISSUER: 'provider',
	OIDC_NAME: 'provider',
	OIDC_CLIENT_ID: 'provider',
	OIDC_CLIENT_SECRET: 'provider'
};

/**
 * Writes the settings file, leaving pinned settings and other keys alone. Returns whether
 * the running process differs from what was saved, so a restart is needed, and the groups of
 * settings whose value this save changed (names only, never values).
 */
export function saveSettings(input: InstanceSettingsInput): {
	changed: boolean;
	groups: SettingsGroup[];
} {
	if (!SETTINGS_FILE) throw new SettingsNotSavable('SETTINGS_FILE is not set');
	const next = asEnvironment(input);
	const saved = readSettingsFile(SETTINGS_FILE);
	const running = runningEnvironment();
	const groups = new Set<SettingsGroup>();
	for (const key of EDITABLE_SETTINGS) {
		if (pinnedSettings.includes(key)) continue;
		if (next[key] !== (saved[key] ?? running[key])) groups.add(SETTINGS_GROUP[key]);
		saved[key] = next[key];
	}
	writeSettingsFile(SETTINGS_FILE, saved);
	const changed = EDITABLE_SETTINGS.some(
		(key) => !pinnedSettings.includes(key) && saved[key] !== running[key]
	);
	logger.info({ changed }, 'instance settings saved');
	return { changed, groups: [...groups] };
}

/**
 * Exits shortly, after the response is sent, so scripts/start.ts starts the app again. The
 * process's row goes first, so the new process does not count it as another process; the exit
 * waits for that at most `RESTART_FORGET_WAIT_MS`, and a row left behind is stale after a minute.
 */
export function restartSoon(): boolean {
	if (!settingsCapabilities.canRestart) return false;
	setTimeout(() => {
		logger.info('restarting to apply the saved settings');
		void within(forgetProcess(), RESTART_FORGET_WAIT_MS)
			.then((outcome) => {
				if (outcome === 'timed out') logger.warn('the app process row was not deleted in time');
			})
			.catch((err: unknown) => logger.warn({ err }, 'the app process row was not deleted'))
			.finally(() => process.exit(RESTART_EXIT_CODE));
	}, 500);
	return true;
}

/** Sends one email with the settings in the form, before they are saved. */
export async function sendTestEmail(input: InstanceSettingsInput, to: string): Promise<void> {
	const transport = nodemailer.createTransport({
		...smtpTransportOptions({
			host: input.smtpHost,
			port: input.smtpPort,
			secure: input.smtpSecurity === 'tls',
			user: input.smtpUser,
			pass: input.smtpUser ? smtpPasswordFor(input).password : undefined
		}),
		connectionTimeout: 10_000,
		greetingTimeout: 10_000,
		socketTimeout: 15_000
	});
	await transport.sendMail({
		from: input.mailFrom,
		to,
		subject: m.instance_test_email_subject({ app: input.appName }),
		text: m.instance_test_email_body({ app: input.appName })
	});
}
