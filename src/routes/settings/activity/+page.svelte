<script lang="ts">
	import { resolve } from '$app/paths';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import Activity from '@lucide/svelte/icons/activity';
	import { m } from '#lib/paraglide/messages.js';
	import { encodeNotePath } from '#lib/notes/href.ts';
	import { formatRelative } from '#lib/format.ts';
	import Badge from '#lib/components/ui/Badge.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import Card from '#lib/components/ui/Card.svelte';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const kindLabel = (kind: string) =>
		({
			create: m.history_kind_create(),
			update: m.history_kind_update(),
			move: m.history_kind_move(),
			delete: m.history_kind_delete(),
			restore: m.history_kind_restore()
		})[kind] ?? kind;
</script>

<svelte:head>
	<title>{m.settings_tab_activity()} · {PUBLIC_APP_NAME}</title>
</svelte:head>

<div class="flex flex-col gap-8">
	<p class="text-lg text-ink-soft">{m.activity_intro()}</p>
	{#if data.activity.length === 0}
		<EmptyState title={m.activity_empty()} description={m.activity_empty_body()}>
			{#snippet icon()}<Activity aria-hidden="true" class="size-8" />{/snippet}
			<Button data-variant="secondary">
				{#snippet render({ props })}
					<a {...props} type={undefined} href={resolve('/settings/connections')}>
						{m.activity_empty_action()}
					</a>
				{/snippet}
			</Button>
		</EmptyState>
	{:else}
		<ul class="flex flex-col gap-5">
			{#each data.activity as c (c.id)}
				<Card as="li" class="flex flex-col gap-4" data-testid="activity-card">
					<div class="flex flex-wrap items-center justify-between gap-3">
						<h2 class="text-2xl">{c.name}</h2>
						<div class="flex flex-wrap gap-2">
							<Badge tone="sun">{m.activity_reads({ count: c.reads })}</Badge>
							<Badge tone="navy">{m.activity_writes({ count: c.writes })}</Badge>
							{#if c.status === 'revoked'}<Badge tone="outline">{m.activity_revoked()}</Badge>{/if}
						</div>
					</div>
					{#if c.recent.length > 0}
						<ul class="flex flex-col gap-1">
							{#each c.recent as change (`${change.path}-${change.version}`)}
								<li class="flex flex-wrap items-baseline gap-x-3 text-lg">
									<span class="text-ink-muted">{formatRelative(change.createdAt)}</span>
									<span class="font-semibold">{kindLabel(change.kind)}</span>
									{#if change.kind === 'delete'}
										<span class="break-words">{change.path}</span>
									{:else}
										<a
											href={resolve(`/history/[...path]?v=${change.version}`, {
												path: encodeNotePath(change.path)
											})}
											class="inline-flex min-h-11 items-center break-words underline underline-offset-4"
										>
											{change.path}
										</a>
									{/if}
								</li>
							{/each}
						</ul>
					{:else}
						<p class="text-ink-muted">{m.activity_no_changes()}</p>
					{/if}
				</Card>
			{/each}
		</ul>
	{/if}
</div>
