<script module lang="ts">
	import { expect } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import NoteIcon from './NoteIcon.svelte';

	const { Story } = preview.meta({
		component: NoteIcon,
		args: { path: 'Projetos/Ideias.md', class: 'size-5 text-navy' }
	});
</script>

<Story
	name="Note"
	play={async ({ canvas, canvasElement }) => {
		await expect(canvas.queryByRole('img')).toBeNull();
		await expect(canvasElement.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
	}}
/>
<Story
	name="Skill"
	args={{ path: 'Skills/tom.md' }}
	play={async ({ canvas }) => {
		await expect(canvas.getByRole('img', { name: 'Skill' })).toHaveClass('size-5', 'text-navy');
	}}
/>
<Story
	name="Folder skill"
	args={{ path: 'Projetos/Restaurante/Skills/Orçamentos.md' }}
	play={async ({ canvas }) => {
		await expect(canvas.getByRole('img', { name: 'Skill' })).toBeVisible();
	}}
/>
<!-- Only a note directly inside a Skills folder is a skill. -->
<Story
	name="Note in a subfolder of Skills"
	args={{ path: 'Skills/Antigas/tom.md' }}
	play={async ({ canvas, canvasElement }) => {
		await expect(canvas.queryByRole('img')).toBeNull();
		await expect(canvasElement.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
	}}
/>
