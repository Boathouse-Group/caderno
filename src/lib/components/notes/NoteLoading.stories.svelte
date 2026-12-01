<script module lang="ts">
	import { expect, waitFor } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import { m } from '#lib/paraglide/messages.js';
	import NoteLoading from './NoteLoading.svelte';

	const { Story } = preview.meta({
		component: NoteLoading,
		args: { loading: true, children: note }
	});
</script>

{#snippet note()}
	<div class="prose-note prose">
		<h2>{m.landing_step_1_title()}</h2>
		<p>{m.landing_step_1_body()}</p>
	</div>
{/snippet}

<Story
	name="Loading"
	play={async ({ canvasElement }) => {
		const content = canvasElement.querySelector('[data-testid="note-loading-content"]');
		await expect(content).toHaveAttribute('aria-busy', 'true');
		await waitFor(() =>
			expect(canvasElement.querySelector('[data-testid="note-loading"]')).toHaveTextContent(
				m.notes_loading()
			)
		);
	}}
/>
<Story
	name="Ready"
	args={{ loading: false }}
	play={async ({ canvasElement }) => {
		await expect(canvasElement.querySelector('[data-testid="note-loading"]')).toBeNull();
		await expect(
			canvasElement.querySelector('[data-testid="note-loading-content"]')
		).toHaveAttribute('aria-busy', 'false');
	}}
/>
<Story name="English" globals={{ locale: 'en' }} />
