<script module lang="ts">
	import { expect } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import Logo from './Logo.svelte';

	const { Story } = preview.meta({ component: Logo, args: { size: 'md', on: 'white' } });
</script>

<Story
	name="Medium"
	play={async ({ canvas }) => {
		// The brand from `.storybook/env-public.ts`, whatever the environment says.
		await expect(canvas.getByTestId('logo')).toHaveTextContent('Caderno');
	}}
/>
<Story name="Small" args={{ size: 'sm' }} />
<Story name="Large" args={{ size: 'lg' }} />
<Story name="Mark only" args={{ size: 'lg', markOnly: true }} />
<Story name="On ink" args={{ on: 'ink' }}>
	{#snippet template(args)}
		<span class="inline-block rounded-card bg-ink p-4"><Logo {...args} /></span>
	{/snippet}
</Story>
<Story name="On sky" args={{ on: 'sky' }}>
	{#snippet template(args)}
		<span class="inline-block rounded-card bg-sky p-4"><Logo {...args} /></span>
	{/snippet}
</Story>
