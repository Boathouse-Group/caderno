<script lang="ts">
	import Building from '@lucide/svelte/icons/building';
	import FileSignature from '@lucide/svelte/icons/receipt-text';
	import Clock from '@lucide/svelte/icons/clock';
	import Globe from '@lucide/svelte/icons/globe';
	import { m } from '#lib/paraglide/messages.js';

	/** Facts about the company behind the hosted service. No availability promises here. */
	const facts = $derived([
		{ icon: Building, title: m.company_registered_title(), body: m.company_registered_body() },
		{ icon: FileSignature, title: m.company_contract_title(), body: m.company_contract_body() },
		{ icon: Clock, title: m.company_support_title(), body: m.company_support_body() },
		{ icon: Globe, title: m.company_eu_title(), body: m.company_eu_body() }
	]);
</script>

<section
	aria-labelledby="company-band-title"
	class="border-y border-line bg-surface"
	data-testid="company-band"
>
	<div class="mx-auto flex max-w-7xl flex-col gap-10 px-4 py-16 sm:px-8 sm:py-20">
		<h2 id="company-band-title" class="text-3xl sm:text-4xl">{m.company_band_title()}</h2>
		<ul class="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
			{#each facts as fact (fact.title)}
				<li class="flex flex-col gap-3">
					<span
						aria-hidden="true"
						class="grid size-12 place-items-center rounded-control bg-selection text-navy"
					>
						<fact.icon class="size-6" />
					</span>
					<h3 class="text-xl sm:text-2xl">{fact.title}</h3>
					<p class="text-lg text-ink-soft">{fact.body}</p>
				</li>
			{/each}
		</ul>
	</div>
</section>
