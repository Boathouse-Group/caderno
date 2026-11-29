<script module lang="ts">
	import { defaults, type Infer } from 'sveltekit-superforms';
	import { zod4 } from 'sveltekit-superforms/adapters';
	import { expect, fn } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { instanceSettingsSchema, type SettingsMessage } from '#lib/schemas/instance.ts';
	import InstanceSettingsForm from './InstanceSettingsForm.svelte';

	type Settings = Infer<typeof instanceSettingsSchema>;

	const ORIGIN = 'https://caderno.example';

	const VALUES: Partial<Settings> = {
		appName: 'Caderno',
		origin: ORIGIN,
		signups: 'invite-only',
		signupAllow: '@example.test',
		mail: 'smtp',
		smtpHost: 'smtp.example.test',
		smtpUser: 'caderno',
		mailFrom: 'Caderno <ola@caderno.example>'
	};

	/** What the setup wizard's load function gives the form (src/lib/server/instance/settings-form.ts). */
	function data(
		values: Partial<Settings> = {},
		{
			message,
			errors,
			...rest
		}: {
			message?: SettingsMessage;
			errors?: Partial<Record<keyof Settings, string[]>>;
			pinned?: string[];
			canSave?: boolean;
			hasSmtpPassword?: boolean;
			hasProviderSecret?: boolean;
		} = {}
	) {
		const form = defaults({ ...VALUES, ...values }, zod4(instanceSettingsSchema));
		return {
			form: {
				...form,
				...(message ? { message } : {}),
				...(errors ? { errors, valid: false } : {})
			},
			pinned: [],
			runningOrigin: ORIGIN,
			canSave: true,
			hasSmtpPassword: true,
			hasProviderSecret: false,
			...rest
		};
	}

	const { Story } = preview.meta({
		component: InstanceSettingsForm,
		args: { data: data(), submitLabel: '' }
	});
</script>

<!-- The button's label comes from the messages at render time, so it follows the language. -->
{#snippet setup(args: { data: ReturnType<typeof data>; signups?: boolean })}
	<div class="max-w-4xl">
		<InstanceSettingsForm {...args} submitLabel={m.setup_settings_submit()} />
	</div>
{/snippet}

<Story name="Setup wizard" template={setup} />
<Story
	name="Admin tab"
	args={{
		signups: false,
		recent: { ensure: fn(() => Promise.resolve(true)), confirm: fn(() => Promise.resolve(true)) }
	}}
>
	{#snippet template(args)}
		<div class="max-w-4xl">
			<InstanceSettingsForm {...args} submitLabel={m.instance_admin_submit()} />
		</div>
	{/snippet}
</Story>
<Story
	name="Fixed by the environment"
	args={{ data: data({}, { pinned: ['appName', 'origin', 'mail', 'smtpHost'] }) }}
	template={setup}
/>
<Story
	name="Cannot save"
	args={{ data: data({}, { canSave: false }) }}
	template={setup}
	play={async ({ canvas }) => {
		await expect(canvas.getByRole('button', { name: m.setup_settings_submit() })).toBeDisabled();
	}}
/>
<Story
	name="Errors"
	args={{
		data: data(
			{ appName: '', smtpHost: '', mailFrom: 'ola' },
			{ errors: { appName: ['required'], smtpHost: ['required'], mailFrom: ['invalid_sender'] } }
		)
	}}
	template={setup}
	play={async ({ canvas }) => {
		await expect(canvas.getByText(m.instance_name_invalid())).toBeVisible();
	}}
/>
<Story
	name="Personal use, emails in the log"
	args={{ data: data({ mail: 'log', smtpHost: '', smtpUser: '' }) }}
	template={setup}
/>
<Story
	name="Another sign-in provider"
	args={{
		data: data(
			{
				signInProvider: 'oidc',
				oidcIssuer: 'https://id.example.test',
				oidcName: 'Empresa',
				oidcClientId: 'caderno'
			},
			{ hasProviderSecret: true }
		)
	}}
	template={setup}
/>
<Story name="Saved" args={{ data: data({}, { message: { kind: 'saved' } }) }} template={setup} />
<Story
	name="Test email sent"
	args={{ data: data({}, { message: { kind: 'test-sent', to: 'ana@example.test' } }) }}
	template={setup}
/>
<Story
	name="Test email failed"
	args={{
		data: data(
			{},
			{ message: { kind: 'test-failed', reason: 'connect ECONNREFUSED 127.0.0.1:587' } }
		)
	}}
	template={setup}
/>
<Story
	name="Restarting"
	args={{
		data: data({}, { message: { kind: 'restarting', boot: 'boot-1', next: `${ORIGIN}/setup` } })
	}}
	template={setup}
/>
<Story name="English" template={setup} globals={{ locale: 'en' }} />
