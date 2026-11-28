<!-- Every Button variant as the pages write it, for theme.svelte.spec.ts. -->
<script lang="ts">
	import { Button } from '@ui-sdk/svelte/button';
</script>

<Button data-variant="primary">Primary</Button>
<Button data-variant="secondary">Secondary</Button>
<Button data-variant="navy">Navy</Button>
<Button data-variant="sun">Sun</Button>
<Button data-variant="danger">Danger</Button>
<Button data-variant="primary" data-size="sm">Small</Button>
<Button data-variant="primary">
	{#snippet render({ props })}<a {...props} type={undefined} href="#notes">
			Open your notes
		</a>{/snippet}
</Button>
