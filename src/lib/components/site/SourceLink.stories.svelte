<script module lang="ts">
	import { expect } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import { m } from '#lib/paraglide/messages.js';
	import SourceLink from './SourceLink.svelte';

	const { Story } = preview.meta({
		component: SourceLink,
		args: { url: 'https://github.com/Boathouse-Group/caderno' }
	});
</script>

<Story
	name="GitHub mark"
	play={async ({ canvas }) => {
		await expect(canvas.getByRole('link', { name: m.site_source_github() })).toBeVisible();
	}}
/>
<Story name="GitHub with text" args={{ text: true }} />
<Story
	name="Another host"
	args={{ url: 'https://git.example.org/caderno' }}
	play={async ({ canvas }) => {
		await expect(canvas.getByRole('link', { name: m.site_source_other() })).toBeVisible();
	}}
/>
<Story
	name="Another host with text"
	args={{ url: 'https://git.example.org/caderno', text: true }}
/>
<Story name="English" args={{ text: true }} globals={{ locale: 'en' }} />
