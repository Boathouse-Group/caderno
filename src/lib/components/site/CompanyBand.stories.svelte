<script module lang="ts">
	import preview from '#storybook/preview.ts';
	import CompanyBand from './CompanyBand.svelte';

	const { Story } = preview.meta({ component: CompanyBand, parameters: { layout: 'fullscreen' } });
</script>

<Story name="Portuguese" />
<Story name="English" globals={{ locale: 'en' }} />
