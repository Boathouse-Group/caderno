<script module lang="ts">
	import { expect, waitFor } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { corpus } from '#lib/markdown/browser/corpus.ts';
	import { mixedNote } from '#lib/markdown/mixed-note.ts';
	import NoteBody from './NoteBody.svelte';

	const NOTE = `## Energia

A fórmula $E=mc^2$ e **negrito**.

\`\`\`python
print("olá")
\`\`\`

- [x] Feito
- [ ] Por fazer
`;

	const render = { context: { path: 'Nota.md', notes: new Map() }, words: corpus()[0].words };

	const { Story } = preview.meta({
		component: NoteBody,
		args: { content: NOTE, render }
	});
</script>

<Story
	name="Rendered in the browser"
	play={async ({ canvasElement }) => {
		await waitFor(() => expect(canvasElement.querySelector('math')).toBeTruthy(), {
			timeout: 20_000
		});
		await expect(canvasElement.querySelector('strong')).toHaveTextContent('negrito');
	}}
/>
<Story
	name="Plain text from the server"
	args={{ render: null }}
	play={async ({ canvasElement }) => {
		await expect(canvasElement.querySelector('.note-render-fallback')).toHaveTextContent(
			m.notes_render_fallback()
		);
	}}
/>
<Story
	name="Past the time limit"
	args={{ content: mixedNote(200_000), limits: { timeLimitMs: 1 } }}
	play={async ({ canvasElement }) => {
		await waitFor(() => expect(canvasElement.querySelector('.note-render-fallback')).toBeTruthy(), {
			timeout: 20_000
		});
	}}
/>
