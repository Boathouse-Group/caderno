<script module lang="ts">
	import { expect } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import { LARGE_NOTE_BYTES } from '#lib/notes/limits.ts';
	import { m } from '#lib/paraglide/messages.js';
	import NoteEditor from './NoteEditor.svelte';

	const NOTE =
		'# Orçamento\n\nA renda, a cozinha e a primeira encomenda.\n\n- [ ] Pedir três orçamentos\n';

	/** Just above 64 KB. */
	const LARGE = `# Arquivo\n\n${'x'.repeat(LARGE_NOTE_BYTES)}\n`;

	const { Story } = preview.meta({ component: NoteEditor, args: { value: NOTE, label: '' } });
</script>

<!-- The editor loads CodeMirror on mount and shows a spinner until then. -->
{#snippet editor(args: { value: string; label: string })}
	<NoteEditor {...args} label={m.notes_editor_label()} class="max-w-3xl" />
{/snippet}

<Story
	name="Markdown"
	template={editor}
	play={async ({ canvas }) => {
		const area = await canvas.findByRole('textbox', { name: m.notes_editor_label() });
		await expect(area).toHaveTextContent('Orçamento');
	}}
/>
<Story
	name="Empty"
	args={{ value: '' }}
	template={editor}
	play={async ({ canvas }) => {
		await canvas.findByRole('textbox', { name: m.notes_editor_label() });
	}}
/>
<Story
	name="English"
	template={editor}
	globals={{ locale: 'en' }}
	play={async ({ canvas }) => {
		await canvas.findByRole('textbox', { name: 'Note text' });
	}}
/>
<Story
	name="Long text"
	args={{ value: Array.from({ length: 12 }, () => NOTE).join('\n') }}
	template={editor}
	play={async ({ canvas }) => {
		await canvas.findByRole('textbox', { name: m.notes_editor_label() });
		await expect(canvas.queryByTestId('large-note')).toBeNull();
	}}
/>
<!-- Above 64 KB a calm notice below the text gives the size and links to the advice on splitting. -->
<Story
	name="Large note"
	args={{ value: LARGE }}
	template={editor}
	play={async ({ canvas }) => {
		await expect(await canvas.findByTestId('large-note')).toHaveTextContent(
			m.notes_large({ kb: 65 })
		);
		await expect(canvas.getByRole('link')).toHaveTextContent(m.notes_large_link());
	}}
/>
