<script lang="ts">
	import { onMount } from 'svelte';
	import { replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import Pencil from '@lucide/svelte/icons/pencil';
	import { Button } from '@ui-sdk/svelte/button';
	import { m } from '#lib/paraglide/messages.js';
	import { encodeNotePath } from '#lib/notes/href.ts';
	import { SKILLS_FOLDER } from '#lib/notes/skills.ts';
	import Alert from '#lib/components/ui/Alert.svelte';
	import Badge from '#lib/components/ui/Badge.svelte';
	import NoteSizeButtons from '#lib/components/notes/NoteSizeButtons.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// The size of the text while reading, as on a note; the cookie set the first HTML. It follows
	// the server's value only when that value changes, so a refresh of the layout's data alone
	// never undoes a size chosen in place.
	const loadedSize = $derived(data.noteSize);
	let size = $derived(loadedSize);

	// The success line of "Back to the default" shows once: the address drops its signal.
	const reset = $derived(data.reset);
	onMount(() => {
		if (data.reset) {
			void replaceState(resolve('/(notebook)/skills/[name]', { name: data.name }), page.state);
		}
	});
</script>

<svelte:head>
	<title>{data.name} · {PUBLIC_APP_NAME}</title>
</svelte:head>

<article class="flex flex-col gap-8" data-testid="built-in-skill" data-note-size={size}>
	<header class="flex flex-col gap-5">
		<nav aria-label={m.notes_breadcrumb()}>
			<ol class="flex flex-wrap items-center gap-1 text-base text-ink-muted">
				<li class="flex items-center gap-1">
					<a
						href={resolve('/(notebook)/folder/[...path]', { path: SKILLS_FOLDER })}
						class="inline-flex min-h-11 items-center rounded-control px-1.5 hover:bg-wash hover:text-ink"
					>
						{SKILLS_FOLDER}
					</a>
				</li>
			</ol>
		</nav>

		<div class="flex flex-col items-start gap-4">
			<h1 class="max-w-full font-note-title text-4xl wrap-anywhere sm:text-5xl">{data.name}</h1>
			<p class="max-w-[68ch] font-note text-lg text-ink-muted lg:max-w-none">
				{data.description}
			</p>
			<div class="flex flex-wrap items-center gap-3 print:hidden">
				<Badge tone="outline">{m.skills_built_in()}</Badge>
				{#if data.copyPath}
					<Button data-variant="secondary">
						{#snippet render({ props })}
							<a
								{...props}
								type={undefined}
								href={resolve('/(notebook)/notes/[...path]', {
									path: encodeNotePath(data.copyPath ?? '')
								})}
							>
								{m.skills_base_open_copy()}
							</a>
						{/snippet}
					</Button>
				{:else}
					<!-- Opens the text in an editor: the copy is written at the first save that changes it. -->
					<Button data-variant="primary" data-testid="built-in-skill-edit">
						{#snippet render({ props })}
							<a
								{...props}
								type={undefined}
								href={resolve('/(notebook)/skills/[name]/edit', { name: data.name })}
							>
								<Pencil aria-hidden="true" class="size-4.5" />
								{m.skills_base_edit()}
							</a>
						{/snippet}
					</Button>
				{/if}
				<NoteSizeButtons bind:size />
			</div>
		</div>
		<p class="max-w-[68ch] text-ink-soft">{m.skills_base_intro()}</p>
	</header>

	{#if reset}
		<Alert kind="success" data-testid="built-in-skill-reset">
			{m.skills_base_reset_done({ name: data.name })}
		</Alert>
	{/if}

	<section class="flex flex-col gap-4" aria-labelledby={data.copyPath ? 'default-text' : undefined}>
		{#if data.copyPath}
			<h2 id="default-text" class="text-2xl">{m.skills_base_default_text()}</h2>
		{/if}
		<!-- Sanitised on the server by the note renderer. -->
		<!-- eslint-disable-next-line svelte/no-at-html-tags -->
		<div class="prose-note prose">{@html data.html}</div>
	</section>
</article>
