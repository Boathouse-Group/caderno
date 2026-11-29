<script module lang="ts">
	import preview from '#storybook/preview.ts';
	import Spinner from './Spinner.svelte';

	const { Story } = preview.meta({ component: Spinner, args: { size: 'md' } });
</script>

<Story name="Medium" />
<Story name="Small" args={{ size: 'sm' }} />
<Story name="Large" args={{ size: 'lg' }} />
<Story name="Decorative" args={{ decorative: true }} />
<Story name="English" globals={{ locale: 'en' }} />
