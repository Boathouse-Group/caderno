<script module lang="ts">
	import preview from '#storybook/preview.ts';
	import {
		HOME_LONG_LINE,
		HOME_SHORT_LINE,
		HOME_STEPS_LINE,
		HOME_STEPS_WINDOWS,
		HOME_WRITER_MARKS
	} from '#lib/brand.ts';
	import HomeLine from './HomeLine.svelte';

	const { Story } = preview.meta({ component: HomeLine, args: { drawing: HOME_SHORT_LINE } });
</script>

<Story name="Short" args={{ class: 'h-10 w-47.5' }} />
<Story name="Long on ink" args={{ drawing: HOME_LONG_LINE, stretch: true, on: 'ink' }}>
	{#snippet template(args)}
		<div class="bg-ink py-6"><HomeLine {...args} class="h-16 w-full" /></div>
	{/snippet}
</Story>
<Story name="Steps" args={{ drawing: HOME_STEPS_LINE, stretch: true, class: 'h-15 w-full' }} />
<Story
	name="Steps window"
	args={{ drawing: HOME_STEPS_WINDOWS[0], stretch: true, clip: true, class: 'h-15 w-40' }}
/>
<Story name="Writer marks on fills" args={{ on: 'fill' }}>
	{#snippet template(args)}
		<div class="flex gap-4">
			<span class="grid size-11 place-items-center rounded-control bg-sun">
				<HomeLine {...args} drawing={HOME_WRITER_MARKS.person} class="size-8" />
			</span>
			<span class="grid size-11 place-items-center rounded-control bg-sky">
				<HomeLine {...args} drawing={HOME_WRITER_MARKS.assistant} class="size-8" />
			</span>
		</div>
	{/snippet}
</Story>
