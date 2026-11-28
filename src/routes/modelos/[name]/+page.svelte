<script lang="ts">
	import { resolve } from '$app/paths';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import FileText from '@lucide/svelte/icons/file-text';
	import { m } from '#lib/paraglide/messages.js';
	import Card from '#lib/components/ui/Card.svelte';
	import Landing from '#lib/components/site/Landing.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const info = $derived(
		{
			'personal-project': { title: m.template_project_title(), body: m.template_project_body() },
			'llm-wiki': { title: m.template_wiki_title(), body: m.template_wiki_body() }
		}[data.name]
	);
</script>

<Landing
	head={`${m.tpl_eyebrow()}: ${info.title}`}
	meta={m.tpl_meta({ template: info.title, app: PUBLIC_APP_NAME })}
	eyebrow={m.tpl_eyebrow()}
	title={info.title}
	lead={info.body}
	cta={{ href: data.user ? resolve('/(notebook)/notes') : resolve('/login'), label: m.tpl_cta() }}
>
	{#snippet hero()}
		<p class="text-lg text-ink-soft">{m.tpl_how()} {m.tpl_not_counted()}</p>
	{/snippet}

	<section class="border-t border-line bg-surface">
		<div
			class="mx-auto grid max-w-7xl items-start gap-10 px-4 py-16 sm:px-8 sm:py-20 lg:grid-cols-[1fr_1.6fr]"
		>
			<div class="flex flex-col gap-5">
				<h2 class="text-3xl sm:text-4xl">{m.tpl_contains_title()}</h2>
				<ul class="flex flex-col gap-3 text-lg" data-testid="template-notes">
					{#each data.paths as path (path)}
						<li class="flex items-start gap-3">
							<FileText aria-hidden="true" class="mt-1 size-5 shrink-0 text-navy" />
							<span class="break-words">{path}</span>
						</li>
					{/each}
				</ul>
			</div>
			{#if data.preview}
				<Card class="flex min-w-0 flex-col gap-4">
					<h2 class="text-2xl sm:text-3xl">{m.tpl_preview_title()}</h2>
					<p class="text-base text-ink-muted">{data.preview.path}</p>
					<pre
						class="rounded-control border border-line bg-wash p-5 font-mono text-lg leading-relaxed wrap-anywhere whitespace-pre-wrap text-ink">{data
							.preview.content}</pre>
				</Card>
			{/if}
		</div>
	</section>
</Landing>
