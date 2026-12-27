<script module lang="ts">
	import { expect, screen, waitFor, within } from 'storybook/test';
	import type { EditorView } from '@codemirror/view';
	import preview from '#storybook/preview.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { renderNote } from '#lib/markdown/render.ts';
	import { rendererWords } from '#lib/markdown/words.ts';
	import NoteEditor from './NoteEditor.svelte';
	import NoteHtml from './NoteHtml.svelte';
	import NoteOutline from './NoteOutline.svelte';

	const TEXT = 'A equipa reuniu-se para rever o que ficou por decidir.\n\n'.repeat(12);
	const NOTE = [
		'## Decisões',
		'### Bancada em **quartzo**',
		'### Pavimento, ver [[Fornecedores|os fornecedores]]',
		'## Orçamento',
		'#### Quem escolhe a cor das paredes, e quando é que essa decisão tem de estar fechada?[^1]',
		'## Calendário'
	]
		.map((heading) => `${heading}\n\n${TEXT}`)
		.join('')
		.concat('[^1]: Até março.\n');
	const HEADINGS = [
		'Decisões',
		'Bancada em quartzo',
		'Pavimento, ver os fornecedores',
		'Orçamento',
		'Quem escolhe a cor das paredes, e quando é que essa decisão tem de estar fechada?',
		'Calendário'
	];

	const html = (markdown: string) =>
		renderNote(markdown, { resolveLink: () => null, words: rendererWords() });

	const { Story } = preview.meta({ component: NoteOutline });

	const button = () => screen.findByRole('button', { name: m.notes_outline() });
	const list = () => within(screen.getByRole('dialog', { name: m.notes_outline() }));
	const labels = (role: 'link' | 'button') =>
		list()
			.getAllByRole(role)
			.map((item) => item.textContent?.trim());
	const top = (element: Element) => element.getBoundingClientRect().top;

	async function openList() {
		(await button()).click();
		await waitFor(() => expect(screen.getByRole('dialog')).toBeVisible());
	}

	let reader = $state<HTMLElement>();
	let view = $state.raw<EditorView>();
	let text = $state(NOTE);
</script>

{#snippet note(markdown: string)}
	<article class="flex max-w-3xl flex-col gap-8">
		<div bind:this={reader}><NoteHtml html={html(markdown)} /></div>
		<NoteOutline {reader} placed={1} />
	</article>
{/snippet}

{#snippet reading()}
	{@render note(NOTE)}
{/snippet}

{#snippet short()}
	{@render note('## Decisões\n\nTexto.\n')}
{/snippet}

{#snippet editing()}
	<article class="flex max-w-3xl flex-col gap-8">
		<NoteEditor bind:value={text} bind:view label={m.notes_editor_label()} />
		<NoteOutline reader={undefined} placed={0} editor={{ view, text }} />
	</article>
{/snippet}

<!-- In the corner of the window while the note goes on below it. -->
<Story
	name="Default"
	template={reading}
	play={async () => {
		const box = (await button()).getBoundingClientRect();
		await expect(box.bottom).toBeLessThanOrEqual(window.innerHeight);
		await expect(box.width).toBeGreaterThanOrEqual(40);
		await expect(screen.queryByRole('dialog')).toBeNull();
	}}
/>
<!-- The accessibility check runs with the list open. The footnotes' own heading is not in it. -->
<Story
	name="Open"
	template={reading}
	play={async () => {
		window.scrollTo({ top: 0, behavior: 'instant' });
		await openList();
		await expect(labels('link')).toEqual(HEADINGS);
	}}
/>
<!-- Storybook stops links, so the scroll itself is proved by tests/e2e/note-outline.e2e.ts. -->
<Story
	name="Go to a heading"
	template={reading}
	play={async ({ canvas, userEvent }) => {
		await openList();
		await userEvent.click(list().getByRole('link', { name: 'Orçamento' }));
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
		const heading = canvas.getByRole('heading', { name: 'Orçamento' });
		await waitFor(() => expect(heading).toHaveFocus());
		heading.scrollIntoView({ behavior: 'instant' });
		// Opened again, the list marks where the reader is, and Escape gives the button the focus.
		await openList();
		await expect(list().getByRole('link', { name: 'Orçamento' })).toHaveAttribute(
			'aria-current',
			'location'
		);
		await userEvent.keyboard('{Escape}');
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
		await waitFor(async () => expect(await button()).toHaveFocus());
	}}
/>
<Story
	name="While editing"
	template={editing}
	play={async ({ canvas, userEvent }) => {
		const area = await canvas.findByRole('textbox', { name: m.notes_editor_label() });
		await openList();
		await expect(labels('button')).toEqual(HEADINGS);
		await userEvent.click(list().getByRole('button', { name: 'Calendário' }));
		await waitFor(() => expect(area).toHaveFocus());
		const line = await waitFor(() => canvas.getByText('Calendário', { exact: false }));
		await waitFor(() => expect(Math.abs(top(line) - 96)).toBeLessThan(12));
		// The cursor is on the heading, and one written now joins the list.
		await userEvent.keyboard('## Novo{Enter}{Enter}');
		await waitFor(async () => {
			await openList();
			await expect(labels('button')).toContain('Novo');
		});
		// The list goes with its button, and stays closed when the headings are back.
		text = '## Novo\n';
		await waitFor(() => expect(screen.queryByTestId('note-outline')).toBeNull());
		text = NOTE;
		await button();
		await expect(screen.queryByRole('dialog')).toBeNull();
	}}
/>
<!-- One heading leads nowhere, so there is no button. -->
<Story
	name="One heading"
	template={short}
	play={async ({ canvas }) => {
		await canvas.findByRole('heading', { name: 'Decisões' });
		await expect(screen.queryByRole('button', { name: m.notes_outline() })).toBeNull();
	}}
/>
<Story
	name="English"
	template={reading}
	globals={{ locale: 'en' }}
	play={async () => {
		await screen.findByRole('button', { name: 'Contents' });
	}}
/>
