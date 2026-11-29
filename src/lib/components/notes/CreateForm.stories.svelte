<script module lang="ts">
	import { Dialog, DialogContent, DialogTitle } from '@ui-sdk/svelte/dialog';
	import { formAction } from '@storybook/sveltekit/forms.mock';
	import { expect, fn, screen, waitFor } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import { m } from '#lib/paraglide/messages.js';
	import CreateForm from './CreateForm.svelte';

	const FOLDERS = ['Projetos', 'Projetos/Restaurante', 'Receitas'];

	const { Story } = preview.meta({
		component: CreateForm,
		args: { kind: 'note', folders: FOLDERS, folder: '', close: fn() },
		// The form lives in an open dialog (its Cancel is the dialog's Close), drawn in the top layer.
		parameters: { a11y: { context: 'body' } }
	});
</script>

{#snippet inDialog(args: {
	kind: 'note' | 'folder';
	folders: string[];
	folder: string;
	close: () => void;
})}
	<Dialog open>
		<DialogContent initialFocus="[data-autofocus]">
			<DialogTitle>
				{args.kind === 'note' ? m.notes_new_note_title() : m.notes_new_folder_title()}
			</DialogTitle>
			<CreateForm {...args} />
		</DialogContent>
	</Dialog>
{/snippet}

<Story name="New note" template={inDialog} />
<Story name="New folder" args={{ kind: 'folder' }} template={inDialog} />
<Story name="In a folder" args={{ folder: 'Projetos/Restaurante' }} template={inDialog} />
<Story
	name="Refused"
	template={inDialog}
	beforeEach={() => {
		formAction.mockResolvedValue({
			type: 'failure',
			status: 400,
			data: { error: { code: 'exists' } }
		});
	}}
	play={async ({ args, userEvent }) => {
		await userEvent.type(await screen.findByLabelText(m.notes_item_name()), 'Ideias');
		await userEvent.click(screen.getByRole('button', { name: m.notes_new_note_create() }));
		await expect(await screen.findByRole('alert')).toHaveTextContent(m.notes_action_exists_note());
		await expect(args.close).not.toHaveBeenCalled();
	}}
/>
<Story
	name="Waiting for the server"
	template={inDialog}
	beforeEach={() => {
		formAction.mockImplementation(() => new Promise(() => {}));
	}}
	play={async ({ userEvent }) => {
		await userEvent.type(await screen.findByLabelText(m.notes_item_name()), 'Ideias');
		const create = screen.getByRole('button', { name: m.notes_new_note_create() });
		await userEvent.click(create);
		await expect(create).toBeDisabled();
	}}
/>
<Story
	name="Created"
	template={inDialog}
	beforeEach={() => {
		formAction.mockResolvedValue({ type: 'redirect', status: 303, location: '/notes/Ideias' });
	}}
	play={async ({ args, userEvent }) => {
		await userEvent.type(await screen.findByLabelText(m.notes_item_name()), 'Ideias');
		await userEvent.click(screen.getByRole('button', { name: m.notes_new_note_create() }));
		await waitFor(() => expect(args.close).toHaveBeenCalledOnce());
	}}
/>
<Story
	name="Long folder names"
	args={{
		folders: [
			...FOLDERS,
			'Projetos/Restaurante/Fornecedores e contactos de quem nos entrega o peixe'
		],
		folder: 'Projetos/Restaurante/Fornecedores e contactos de quem nos entrega o peixe'
	}}
	template={inDialog}
/>
<Story name="English" template={inDialog} globals={{ locale: 'en' }} />
