<script module lang="ts">
	import preview from '#storybook/preview.ts';
	import LogoLine from './LogoLine.svelte';

	const { Story } = preview.meta({ component: LogoLine, parameters: { layout: 'fullscreen' } });
</script>

<Story name="Full width" />
<Story name="Narrow" args={{ class: 'max-w-xs' }} />
