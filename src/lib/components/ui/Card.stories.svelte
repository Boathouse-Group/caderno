<script module lang="ts">
	import preview from '#storybook/preview.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Card from './Card.svelte';

	const { Story } = preview.meta({
		component: Card,
		args: { tone: 'surface', shadow: 'card', padding: 'md', class: 'max-w-md', children: body }
	});
</script>

{#snippet body()}
	<h3 class="text-2xl">{m.landing_step_1_title()}</h3>
	<p class="mt-2 text-lg text-ink-soft">{m.landing_step_1_body()}</p>
{/snippet}

{#snippet navyBody()}
	<h3 class="text-2xl">{m.landing_step_2_title()}</h3>
	<p class="mt-2 text-lg text-on-navy-soft">{m.landing_step_2_body()}</p>
{/snippet}

{#snippet longBody()}
	<h3 class="text-2xl">{m.notes_conflict_title()}</h3>
	<p class="mt-2 text-lg text-ink-soft">{m.storage_full()}</p>
{/snippet}

<Story name="Surface" />
<Story name="Navy" args={{ tone: 'navy', children: navyBody }} />
<Story name="Selection without shadow" args={{ tone: 'selection', shadow: 'none' }} />
<Story name="Small padding" args={{ padding: 'sm' }} />
<Story name="Large padding" args={{ padding: 'lg' }} />
<Story name="Long text" args={{ children: longBody }} />
<Story name="English" globals={{ locale: 'en' }} />
