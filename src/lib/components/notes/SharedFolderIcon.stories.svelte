<script module lang="ts">
	import { expect } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import { m } from '#lib/paraglide/messages.js';
	import SharedFolderIcon from './SharedFolderIcon.svelte';

	const { Story } = preview.meta({
		component: SharedFolderIcon,
		args: { kind: 'share', class: 'size-4 text-navy' }
	});
</script>

<Story
	name="Shared folder"
	play={async ({ canvas }) => {
		const icon = canvas.getByRole('img', { name: m.notes_shared_note() });
		await expect(icon.getBoundingClientRect().width).toBe(16);
		await expect(icon.querySelectorAll('circle.fill-sky')).toHaveLength(3);
	}}
/>
<Story
	name="Team space"
	args={{ kind: 'team' }}
	play={async ({ canvas }) => {
		await expect(canvas.getByRole('img', { name: m.team_space_icon() })).toBeVisible();
	}}
/>
<!-- Where the text beside it says whose folder it is. -->
<Story
	name="Folder page"
	args={{ decorative: true, class: 'size-10 text-navy' }}
	play={async ({ canvas }) => {
		await expect(canvas.queryByRole('img')).toBeNull();
		await expect(canvas.getByTestId('shared-folder-icon')).toHaveAttribute('aria-hidden', 'true');
	}}
/>
<Story name="English" globals={{ locale: 'en' }} />
