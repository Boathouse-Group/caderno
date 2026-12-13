<script module lang="ts">
	import { expect } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import SkillIcon from './SkillIcon.svelte';

	const { Story } = preview.meta({
		component: SkillIcon,
		args: { class: 'size-4 text-ink-muted' }
	});
</script>

<Story
	name="Sidebar"
	play={async ({ canvas }) => {
		const icon = canvas.getByRole('img', { name: 'Skill' });
		await expect(icon.getBoundingClientRect().width).toBe(16);
		await expect(icon).toHaveAttribute('fill', 'none');
		await expect(icon).toHaveAttribute('stroke-width', '2');
	}}
/>
<Story name="Notes list" args={{ class: 'size-5 text-navy' }} />
<Story name="Folder page" args={{ class: 'size-6 text-navy' }} />
<Story
	name="English"
	globals={{ locale: 'en' }}
	play={async ({ canvas }) => {
		await expect(canvas.getByRole('img', { name: 'Skill' })).toBeVisible();
	}}
/>
