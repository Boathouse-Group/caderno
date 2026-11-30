<script module lang="ts">
	import preview from '#storybook/preview.ts';
	import SiteFooter from './SiteFooter.svelte';

	const { Story } = preview.meta({
		component: SiteFooter,
		args: { variant: 'full', hosted: true },
		parameters: { layout: 'fullscreen' }
	});
</script>

<Story name="Full" />
<Story name="Full with the name" args={{ word: true }} />
<Story name="Full without legal pages" args={{ hosted: false }} />
<Story name="Short" args={{ variant: 'short' }} />
<Story name="Short without legal pages" args={{ variant: 'short', hosted: false }} />
<Story name="English" globals={{ locale: 'en' }} />
