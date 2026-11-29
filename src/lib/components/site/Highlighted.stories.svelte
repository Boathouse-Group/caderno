<script module lang="ts">
	import { expect } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { MessagePart } from '#lib/paraglide/runtime.js';
	import Highlighted from './Highlighted.svelte';

	const { Story } = preview.meta({ component: Highlighted, args: { text: '' } });
</script>

<!-- At the homepage's title size. The parts are read at render time, so they follow the language. -->
{#snippet title(parts: () => string | readonly MessagePart[], narrow = false)}
	<h1
		class={['text-5xl leading-[1.05] text-balance sm:text-6xl', narrow ? 'max-w-xs' : 'max-w-4xl']}
	>
		<Highlighted text={parts()} />
	</h1>
{/snippet}

<Story
	name="Sun and sky"
	play={async ({ canvasElement }) => {
		await expect(canvasElement.querySelectorAll('[data-mark="sun"]').length).toBeGreaterThan(0);
		await expect(canvasElement.querySelectorAll('[data-mark="sky"]').length).toBeGreaterThan(0);
	}}
>
	{#snippet template()}{@render title(() => m.home_title.parts())}{/snippet}
</Story>
<Story name="Another title">
	{#snippet template()}{@render title(() => m.home_point_title.parts())}{/snippet}
</Story>
<Story name="Plain text">
	{#snippet template()}{@render title(() => m.notes_empty_title())}{/snippet}
</Story>
<Story name="Narrow">
	{#snippet template()}{@render title(() => m.home_title.parts(), true)}{/snippet}
</Story>
<Story name="English" globals={{ locale: 'en' }}>
	{#snippet template()}{@render title(() => m.home_title.parts())}{/snippet}
</Story>
