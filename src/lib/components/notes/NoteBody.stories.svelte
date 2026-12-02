<script module lang="ts">
	import { expect, waitFor } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { corpus } from '#lib/markdown/browser/corpus.ts';
	import NoteBody from './NoteBody.svelte';

	const NOTE = `## Energia

A fórmula $E=mc^2$ e **negrito**.

\`\`\`python
print("olá")
\`\`\`

- [x] Feito
- [ ] Por fazer
`;

	/** What the server sends for the browser to render from. */
	const render = { context: { path: 'Nota.md', notes: new Map() }, words: corpus()[0].words };

	const { Story } = preview.meta({
		component: NoteBody,
		args: { content: NOTE, render: null }
	});
</script>

<!-- Storybook makes each arg reactive state, whose proxies a worker's message cannot carry, so
     the render input is given to the body here and not as an arg. -->
{#snippet rendered(args: { content: string; limits?: { timeLimitMs?: number } })}
	<NoteBody content={args.content} limits={args.limits} {render} />
{/snippet}

<Story
	name="Rendered in the browser"
	template={rendered}
	play={async ({ canvasElement }) => {
		await waitFor(() => expect(canvasElement.querySelector('math')).toBeTruthy(), {
			timeout: 12_000
		});
		await expect(canvasElement.querySelector('strong')).toHaveTextContent('negrito');
		await expect(canvasElement.querySelector('.note-render-fallback')).toBeNull();
	}}
/>
<Story
	name="Plain text from the server"
	play={async ({ canvasElement }) => {
		await expect(canvasElement.querySelector('.note-render-fallback')).toHaveTextContent(
			m.notes_render_fallback()
		);
	}}
/>
<Story
	name="Past the time limit"
	template={rendered}
	args={{ content: 'Um parágrafo com **negrito**.\n\n'.repeat(4000), limits: { timeLimitMs: 1 } }}
	play={async ({ canvasElement }) => {
		await waitFor(() => expect(canvasElement.querySelector('.note-render-fallback')).toBeTruthy(), {
			timeout: 12_000
		});
	}}
/>
