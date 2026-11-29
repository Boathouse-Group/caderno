<script module lang="ts">
	import { formAction } from '@storybook/sveltekit/forms.mock';
	import { expect, fn, waitFor } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import { m } from '#lib/paraglide/messages.js';
	import RecentSignInSteps from './RecentSignInSteps.svelte';

	const { Story } = preview.meta({
		component: RecentSignInSteps,
		args: { email: 'ana@example.test', hasPasskey: true, onconfirmed: fn() }
	});
</script>

<Story name="Passkey or code" />
<Story name="Code only" args={{ hasPasskey: false }} />
<Story
	name="Sends a code, then confirms"
	args={{ hasPasskey: false }}
	beforeEach={() => {
		formAction.mockResolvedValue({ type: 'success', status: 200, data: { recent: 'sent' } });
	}}
	play={async ({ args, canvas, userEvent }) => {
		await userEvent.click(canvas.getByRole('button', { name: m.admin_reauth_send_code() }));
		const field = await canvas.findByLabelText(m.login_code_label());
		await expect(canvas.getByTestId('recent-sign-in-sent')).toHaveTextContent('ana@example.test');
		formAction.mockResolvedValue({ type: 'success', status: 200, data: { recent: 'confirmed' } });
		await userEvent.type(field, '123456');
		await userEvent.click(canvas.getByRole('button', { name: m.admin_reauth_confirm() }));
		await waitFor(() => expect(args.onconfirmed).toHaveBeenCalledOnce());
	}}
/>
<Story name="Code sent" args={{ answer: 'sent' }} />
<Story name="Wrong code" args={{ answer: 'invalid' }} />
<Story name="Too many tries" args={{ answer: 'attempts' }} />
<Story name="Too many requests" args={{ answer: 'limited' }} />
<Story name="Confirmed without scripts" args={{ answer: 'confirmed' }} />
<Story
	name="Long email"
	args={{
		answer: 'sent',
		email: 'uma.pessoa.com.um.endereco.muito.comprido@departamento.empresa.example.test'
	}}
/>
<Story name="English" globals={{ locale: 'en' }} />
