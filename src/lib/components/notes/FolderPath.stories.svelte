<script module lang="ts">
	import { expect } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import { m } from '#lib/paraglide/messages.js';
	import FolderPath from './FolderPath.svelte';

	const { Story } = preview.meta({ component: FolderPath, args: { path: 'Projetos/Obra' } });
</script>

<!-- In running text, as the lists show it. -->
{#snippet text(args: { path: string; kind?: 'share' | 'team' | null })}
	<p class="text-ink-muted"><FolderPath {...args} /></p>
{/snippet}

<Story
	name="Own folder"
	template={text}
	play={async ({ canvas, canvasElement }) => {
		await expect(canvasElement.textContent?.trim()).toBe('Projetos/Obra');
		await expect(canvas.queryByRole('img')).toBeNull();
	}}
/>
<Story
	name="Shared folder in a folder"
	args={{ kind: 'share' }}
	template={text}
	play={async ({ canvas }) => {
		await expect(canvas.getByRole('img', { name: m.notes_shared_note() })).toBeVisible();
	}}
/>
<!-- The path itself says it is a shared folder, as in the record of a change. -->
<Story
	name="Shared folder at the top"
	args={{ path: '@Obra/Atas' }}
	template={text}
	play={async ({ canvas, canvasElement }) => {
		await expect(canvasElement.textContent?.trim()).toBe('Obra/Atas');
		await expect(canvas.getByRole('img', { name: m.notes_shared_note() })).toBeVisible();
	}}
/>
<Story
	name="Team space"
	args={{ path: '@Equipa', kind: 'team' }}
	template={text}
	play={async ({ canvas, canvasElement }) => {
		await expect(canvasElement.textContent?.trim()).toBe('Equipa');
		await expect(canvas.getByRole('img', { name: m.team_space_icon() })).toBeVisible();
	}}
/>
