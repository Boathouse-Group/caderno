<script module lang="ts">
	import { expect, screen, waitFor } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import { m } from '#lib/paraglide/messages.js';
	import CreateDialog from './CreateDialog.svelte';

	const { Story } = preview.meta({
		component: CreateDialog,
		args: {
			kind: 'note',
			open: true,
			folders: [{ path: 'Projetos' }, { path: 'Projetos/Restaurante' }, { path: 'Receitas' }]
		},
		// The dialog is drawn in the top layer, outside the story's root.
		parameters: { a11y: { context: 'body' } }
	});
</script>

<Story
	name="New note"
	play={async () => {
		const dialog = await screen.findByRole('dialog', { name: m.notes_new_note_title() });
		await expect(dialog).toBeVisible();
		// The name field takes the focus.
		await expect(screen.getByLabelText(m.notes_item_name())).toHaveFocus();
	}}
/>
<Story name="New folder" args={{ kind: 'folder', folder: 'Projetos' }} />
<Story
	name="Closes with Escape"
	play={async ({ userEvent }) => {
		await screen.findByRole('dialog');
		await userEvent.keyboard('{Escape}');
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
	}}
/>
<Story name="English" globals={{ locale: 'en' }} />
