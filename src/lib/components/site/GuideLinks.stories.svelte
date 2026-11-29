<script module lang="ts">
	import preview from '#storybook/preview.ts';
	import GuideLinks from './GuideLinks.svelte';

	const { Story } = preview.meta({ component: GuideLinks });
</script>

<Story name="Portuguese" />
<Story name="Narrow" args={{ class: 'max-w-56' }} />
<Story name="English" globals={{ locale: 'en' }} />
