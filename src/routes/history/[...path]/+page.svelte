<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import { m } from '#lib/paraglide/messages.js';
	import { encodeNotePath } from '#lib/notes/href.ts';
	import { noteName } from '#lib/notes/tree.ts';
	import { formatDateTime } from '#lib/format.ts';
	import { MAX_NOTE_KB } from '#lib/notes/limits.ts';
	import Alert from '#lib/components/ui/Alert.svelte';
	import Badge from '#lib/components/ui/Badge.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import Card from '#lib/components/ui/Card.svelte';
	import NoteBody from '#lib/components/notes/NoteBody.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const kindLabel = (kind: string) =>
		({
			create: m.history_kind_create(),
			update: m.history_kind_update(),
			move: m.history_kind_move(),
			delete: m.history_kind_delete(),
			restore: m.history_kind_restore()
		})[kind] ?? kind;

	const notePath = $derived(encodeNotePath(data.path));
	/** The body shown: the note and the version, as the key of its block. */
	const bodyKey = $derived(`${data.path}#${data.shown.version}`);
	/**
	 * The title a body gave, with the key of that body. The version's own title (decision 0151) is
	 * the note's file name until the browser's render of the version gives the title its text
	 * gives, and again for the next version; a reload of equal page data keeps the body and so its
	 * title.
	 */
	let given = $state<{ key: string; title: string } | null>(null);
	const versionTitle = $derived(given?.key === bodyKey ? given.title : noteName(data.path));
	function showTitle(title: string) {
		given = { key: bodyKey, title };
	}
</script>

<svelte:head>
	<title>{m.history_title()} · {versionTitle} · {PUBLIC_APP_NAME}</title>
</svelte:head>

<div
	class="mx-auto grid w-full max-w-7xl gap-8 px-4 pt-4.5 pb-10 sm:px-8 lg:grid-cols-[22rem_minmax(0,1fr)] lg:gap-12"
>
	<aside class="flex flex-col gap-4">
		<a
			href={resolve('/(notebook)/notes/[...path]', { path: notePath })}
			class="inline-flex min-h-11 items-center gap-2 self-start font-semibold underline-offset-4 hover:underline"
		>
			<ArrowLeft aria-hidden="true" class="size-5" />
			{data.title}
		</a>
		<h1 class="text-3xl">{m.history_title()}</h1>
		<ol class="flex flex-col gap-2" data-testid="history-list">
			{#each data.versions as v (v.version)}
				<li>
					<a
						href={resolve(`/history/[...path]?v=${v.version}`, { path: notePath })}
						aria-current={v.version === data.shown.version ? 'page' : undefined}
						class={[
							'flex flex-col gap-1 rounded-control px-4 py-3',
							v.version === data.shown.version ? 'bg-selection' : 'hover:bg-wash'
						]}
					>
						<span class="flex flex-wrap items-center gap-2 font-semibold">
							{m.notes_version({ version: v.version })}
							<Badge tone="outline">{kindLabel(v.kind)}</Badge>
						</span>
						<span class="text-ink-soft">
							{v.byOther ? m.history_by_other() : (v.connectionName ?? m.history_by_you())} · {formatDateTime(
								v.createdAt
							)}
						</span>
					</a>
				</li>
			{/each}
		</ol>
	</aside>

	<!-- The version reads at the size chosen on the note page (decision 0126). -->
	<div class="flex min-w-0 flex-col gap-6" data-note-size={data.noteSize}>
		<div class="flex flex-wrap items-center justify-between gap-4">
			<div class="flex min-w-0 flex-col gap-1">
				<h2 class="text-2xl wrap-anywhere" data-testid="history-version-title">{versionTitle}</h2>
				<p class="text-lg text-ink-soft">
					{m.notes_version({ version: data.shown.version })} · {formatDateTime(
						data.shown.createdAt
					)}
				</p>
			</div>
			{#if data.shown.version !== data.current}
				<form method="POST" action="?/restore" use:enhance>
					<input type="hidden" name="version" value={data.shown.version} />
					<Button data-variant="primary" type="submit" data-testid="restore-version">
						<RotateCcw aria-hidden="true" class="size-5" />
						{m.history_restore()}
					</Button>
				</form>
			{:else}
				<Badge tone="sun">{m.history_current()}</Badge>
			{/if}
		</div>
		{#if form && 'tooLarge' in form && form.tooLarge}
			<Alert kind="error">{m.notes_too_large({ kb: MAX_NOTE_KB })}</Alert>
		{/if}
		{#if form && 'storageFull' in form && form.storageFull}
			<Alert kind="error" data-testid="storage-full-alert">{m.storage_full()}</Alert>
		{/if}
		{#if form && 'busy' in form && form.busy}
			<Alert kind="error" data-testid="busy-alert">{m.notes_action_busy()}</Alert>
		{/if}
		<Card>
			<!-- A fresh body per version shown, so the text of another version never shows under its header. -->
			{#key bodyKey}
				<NoteBody
					content={data.shown.content}
					render={data.shown.render}
					titleOf={data.path}
					ontitle={showTitle}
					data-testid="history-content"
				/>
			{/key}
		</Card>
	</div>
</div>
