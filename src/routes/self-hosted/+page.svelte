<script lang="ts">
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import Check from '@lucide/svelte/icons/check';
	import { m } from '#lib/paraglide/messages.js';
	import Card from '#lib/components/ui/Card.svelte';
	import Landing from '#lib/components/site/Landing.svelte';
	import CompanyBand from '#lib/components/site/CompanyBand.svelte';
	import { SOURCE_FOLDER, SOURCE_URL } from '#lib/components/site/links.ts';

	const app = PUBLIC_APP_NAME;

	/** Mirrors compose.yaml and the setup wizard (wiki/features/self-hosting.md). */
	const steps = $derived([
		{ body: m.selfhost_install_1(), code: `git clone ${SOURCE_URL}.git\ncd ${SOURCE_FOLDER}` },
		{ body: m.selfhost_install_2(), code: 'docker compose up -d' },
		{ body: m.selfhost_install_3(), code: 'docker compose logs app | grep "SETUP REQUIRED"' },
		{ body: m.selfhost_install_4(), code: null }
	]);

	const needs = $derived([
		m.selfhost_need_server(),
		m.selfhost_need_domain(),
		m.selfhost_need_smtp()
	]);
</script>

<Landing
	head={m.selfhost_head()}
	meta={m.selfhost_meta({ app })}
	title={m.selfhost_title({ app })}
	lead={m.selfhost_lead()}
	cta={{ href: SOURCE_URL, label: m.selfhost_cta() }}
	sections={[
		{ title: m.selfhost_limits_title(), body: m.selfhost_limits_body() },
		{ title: m.selfhost_license_title(), body: m.selfhost_license_body() }
	]}
>
	<section class="border-t border-line">
		<div class="mx-auto grid max-w-7xl gap-12 px-4 py-16 sm:px-8 sm:py-20 lg:grid-cols-[1fr_1.4fr]">
			<div class="flex flex-col gap-6">
				<h2 class="text-3xl sm:text-4xl">{m.selfhost_need_title()}</h2>
				<ul class="flex flex-col gap-4 text-lg">
					{#each needs as need (need)}
						<li class="flex gap-3">
							<Check aria-hidden="true" class="mt-1 size-5 shrink-0 text-navy" />
							{need}
						</li>
					{/each}
				</ul>
			</div>

			<Card class="flex min-w-0 flex-col gap-6">
				<h2 class="text-3xl sm:text-4xl">{m.selfhost_install_title()}</h2>
				<ol class="flex flex-col gap-6">
					{#each steps as step, i (i)}
						<li class="flex min-w-0 gap-4">
							<span
								aria-hidden="true"
								class="grid size-9 shrink-0 place-items-center rounded-control bg-sky font-semibold text-ink"
							>
								{i + 1}
							</span>
							<div class="flex min-w-0 flex-1 flex-col gap-3 pt-1">
								<p class="text-lg">{step.body}</p>
								{#if step.code}
									<pre
										class="rounded-control border border-line bg-wash p-4 text-base wrap-anywhere whitespace-pre-wrap text-ink"><code
											>{step.code}</code
										></pre>
								{/if}
							</div>
						</li>
					{/each}
				</ol>
			</Card>
		</div>
	</section>

	<CompanyBand />
</Landing>
