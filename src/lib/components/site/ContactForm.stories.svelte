<script module lang="ts">
	import { defaults } from 'sveltekit-superforms';
	import { zod4 } from 'sveltekit-superforms/adapters';
	import { formAction } from '@storybook/sveltekit/forms.mock';
	import { expect, waitFor } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { contactSchema } from '#lib/schemas/contact.ts';
	import ContactForm from './ContactForm.svelte';

	type ContactMessage = { kind: 'sent'; email: string } | { kind: 'error' } | { kind: 'limited' };

	/** The form as the companies page's load function gives it, with a message from a post. */
	const form = (message?: ContactMessage) => ({
		...defaults(zod4(contactSchema)),
		...(message ? { message } : {})
	});

	/** The server's answer to an empty post. */
	const invalid = () => ({
		...form(),
		posted: true,
		valid: false,
		errors: { name: ['required'], email: ['invalid'], company: ['required'], message: ['short'] }
	});

	const { Story } = preview.meta({ component: ContactForm, args: { data: form() } });
</script>

{#snippet narrow(args: { data: ReturnType<typeof form> })}
	<div class="max-w-3xl"><ContactForm {...args} /></div>
{/snippet}

<Story name="Empty" template={narrow} />
<Story
	name="Fields missing"
	template={narrow}
	beforeEach={() => {
		// The form is `novalidate`: the server checks it and answers with the form and its errors.
		formAction.mockResolvedValue({
			type: 'failure',
			status: 400,
			data: { form: invalid() }
		});
	}}
	play={async ({ canvas, userEvent }) => {
		await userEvent.click(canvas.getByRole('button', { name: m.contact_submit() }));
		await waitFor(() => expect(canvas.getByText(m.contact_name_invalid())).toBeVisible());
		await expect(canvas.getByText(m.contact_message_invalid())).toBeVisible();
	}}
/>
<Story
	name="Sends"
	template={narrow}
	beforeEach={() => {
		formAction.mockResolvedValue({
			type: 'success',
			status: 200,
			data: { form: { ...form(), message: { kind: 'sent', email: 'ana@example.test' } } }
		});
	}}
	play={async ({ canvas, userEvent }) => {
		await userEvent.type(canvas.getByLabelText(m.contact_name()), 'Ana');
		await userEvent.type(canvas.getByLabelText(m.contact_email()), 'ana@example.test');
		await userEvent.type(canvas.getByLabelText(m.contact_company()), 'Restaurante');
		await userEvent.type(canvas.getByLabelText(m.contact_message()), 'Queremos falar convosco.');
		await userEvent.click(canvas.getByRole('button', { name: m.contact_submit() }));
		await expect(await canvas.findByTestId('contact-sent')).toHaveTextContent('ana@example.test');
	}}
/>
<Story name="Errors from the server" args={{ data: invalid() }} template={narrow} />
<Story name="Sending failed" args={{ data: form({ kind: 'error' }) }} template={narrow} />
<Story name="Too many requests" args={{ data: form({ kind: 'limited' }) }} template={narrow} />
<Story
	name="Sent"
	args={{ data: form({ kind: 'sent', email: 'ana@example.test' }) }}
	template={narrow}
/>
<Story name="English" template={narrow} globals={{ locale: 'en' }} />
