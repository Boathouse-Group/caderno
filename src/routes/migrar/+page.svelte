<script lang="ts">
	import { resolve } from '$app/paths';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import Check from '@lucide/svelte/icons/check';
	import X from '@lucide/svelte/icons/x';
	import { m } from '#lib/paraglide/messages.js';
	import Card from '#lib/components/ui/Card.svelte';
	import Landing from '#lib/components/site/Landing.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const lists = $derived([
		{
			title: m.migrate_kept_title(),
			kept: true,
			items: [m.migrate_kept_1(), m.migrate_kept_2(), m.migrate_kept_3(), m.migrate_kept_4()]
		},
		{
			title: m.migrate_left_title(),
			kept: false,
			items: [m.migrate_left_1(), m.migrate_left_2()]
		}
	]);
</script>

<Landing
	head={m.migrate_head()}
	meta={m.migrate_meta({ app: PUBLIC_APP_NAME })}
	title={m.migrate_title()}
	lead={m.migrate_lead()}
	cta={data.user
		? { href: resolve('/settings/data'), label: m.migrate_cta_import() }
		: { href: resolve('/login'), label: m.site_cta_open() }}
	sections={[
		{ title: m.migrate_1_title(), body: m.migrate_1_body() },
		{ title: m.migrate_2_title(), body: m.migrate_2_body() },
		{ title: m.migrate_3_title(), body: m.migrate_3_body() }
	]}
>
	<section class="border-t border-line">
		<div class="mx-auto grid max-w-7xl gap-8 px-4 py-16 sm:px-8 sm:py-20 md:grid-cols-2">
			{#each lists as list (list.title)}
				<Card tone={list.kept ? 'selection' : 'surface'} class="flex flex-col gap-5">
					<h2 class="text-2xl sm:text-3xl">{list.title}</h2>
					<ul class="flex flex-col gap-3 text-lg">
						{#each list.items as item (item)}
							<li class="flex gap-3">
								<span
									aria-hidden="true"
									class={[
										'mt-0.5 grid size-6 shrink-0 place-items-center rounded-check',
										list.kept ? 'bg-navy text-paper' : 'border border-line-strong text-ink-soft'
									]}
								>
									{#if list.kept}
										<Check class="size-4" strokeWidth={2.5} />
									{:else}
										<X class="size-4" strokeWidth={2.5} />
									{/if}
								</span>
								{item}
							</li>
						{/each}
					</ul>
				</Card>
			{/each}
		</div>
	</section>
</Landing>
