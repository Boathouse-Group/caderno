<script lang="ts">
	import { resolve } from '$app/paths';
	import type { ClassValue } from 'svelte/elements';
	import { m } from '#lib/paraglide/messages.js';
	import { SITE_GUIDES } from './links';

	interface Props {
		class?: ClassValue;
	}

	let { class: className }: Props = $props();
</script>

<ul aria-label={m.site_guides_label()} class={['flex flex-wrap gap-2', className]}>
	{#each SITE_GUIDES as guide (guide.client)}
		<li>
			<a
				href={resolve('/ligar/[client]', { client: guide.client })}
				title={m.site_guide_link({ client: guide.name })}
				class="inline-flex min-h-11 items-center rounded-control border border-line-strong bg-surface px-4 text-button font-semibold transition-colors hover:bg-wash sm:min-h-10"
			>
				{guide.name}
			</a>
		</li>
	{/each}
</ul>
