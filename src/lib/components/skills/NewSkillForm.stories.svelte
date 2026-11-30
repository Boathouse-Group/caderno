<script module lang="ts">
	import { defaults } from 'sveltekit-superforms';
	import { zod4 } from 'sveltekit-superforms/adapters';
	import { formAction } from '@storybook/sveltekit/forms.mock';
	import { expect, waitFor } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { NEW_SKILL_FORM } from '#lib/notes/skills.ts';
	import { folderSkillSchema } from '#lib/schemas/settings.ts';
	import NewSkillForm from './NewSkillForm.svelte';

	/** The form as the skills folder's load gives it. */
	const form = () => defaults(zod4(folderSkillSchema), { id: NEW_SKILL_FORM });

	/** The server's answer to a name that is taken, or past the storage cap. */
	const refused = (code: string) => ({
		...form(),
		data: { title: 'Relatórios', description: 'Como gosto de relatórios.' },
		posted: true,
		valid: false,
		errors: { title: [code] }
	});

	const { Story } = preview.meta({ component: NewSkillForm, args: { data: form() } });
</script>

{#snippet narrow(args: { data: ReturnType<typeof form> })}
	<div class="max-w-3xl"><NewSkillForm {...args} /></div>
{/snippet}

<Story name="Empty" template={narrow} />
<Story
	name="Name taken"
	template={narrow}
	beforeEach={() => {
		formAction.mockResolvedValue({
			type: 'failure',
			status: 400,
			data: { form: refused('conflict') }
		});
	}}
	play={async ({ canvas, userEvent }) => {
		await userEvent.type(canvas.getByLabelText(m.skills_new_name()), 'Relatórios');
		await userEvent.type(
			canvas.getByLabelText(m.skills_new_description()),
			'Como gosto de relatórios.'
		);
		await userEvent.click(canvas.getByRole('button', { name: m.skills_new_create() }));
		await waitFor(() => expect(canvas.getByText(m.skills_new_name_invalid())).toBeVisible());
	}}
/>
<Story name="Storage full" args={{ data: refused('storage_full') }} template={narrow} />
<Story name="English" template={narrow} globals={{ locale: 'en' }} />
