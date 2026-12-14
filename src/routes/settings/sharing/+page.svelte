<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import FolderClosed from '@lucide/svelte/icons/folder-closed';
	import {
		AlertDialog,
		AlertDialogBackdrop,
		AlertDialogClose,
		AlertDialogContent,
		AlertDialogDescription,
		AlertDialogTitle,
		createConfirm
	} from '@ui-sdk/svelte/alert-dialog';
	import type { DialogContentState } from '@ui-sdk/svelte/dialog';
	import { m } from '#lib/paraglide/messages.js';
	import { askFirst, type Question } from '#lib/confirm.ts';
	import { encodeNotePath } from '#lib/notes/href.ts';
	import { readablePath } from '#lib/notes/mount-path.ts';
	import SharedFolderIcon from '#lib/components/notes/SharedFolderIcon.svelte';
	import Badge from '#lib/components/ui/Badge.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import Card from '#lib/components/ui/Card.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const stateText = {
		signup: m.sharing_waiting,
		pending: m.sharing_state_pending,
		accepted: m.sharing_state_accepted,
		declined: m.sharing_state_declined
	} as const;
	const stateTone = {
		signup: 'sun',
		pending: 'sun',
		accepted: 'navy',
		declined: 'outline'
	} as const;

	const accessText = (access: 'read' | 'write') =>
		access === 'write' ? m.sharing_access_write() : m.sharing_access_read();

	const ask = createConfirm<Question>();
</script>

<svelte:head>
	<title>{m.settings_tab_sharing()} · {PUBLIC_APP_NAME}</title>
</svelte:head>

<div class="flex flex-col gap-12">
	<p class="text-lg text-ink-soft">{m.sharing_settings_intro()}</p>

	<section class="flex flex-col gap-6" aria-labelledby="my-shares">
		<h2 id="my-shares" class="text-3xl">{m.sharing_list_title()}</h2>
		{#if data.shares.length === 0}
			<p class="text-lg text-ink-muted">{m.sharing_list_empty()}</p>
		{:else}
			<ul class="flex flex-col gap-4">
				{#each data.shares as s (s.id)}
					<Card
						as="li"
						class="flex flex-wrap items-center justify-between gap-4"
						data-testid="share-card"
					>
						<div class="flex min-w-0 flex-col gap-2">
							<a
								href={resolve('/(notebook)/folder/[...path]', {
									path: encodeNotePath(s.folderPath)
								})}
								class="flex min-h-11 items-center gap-2 text-xl font-semibold wrap-anywhere text-navy underline-offset-4 hover:underline"
							>
								<FolderClosed aria-hidden="true" class="size-5 shrink-0" />
								{s.folderPath}
							</a>
							<div class="flex flex-wrap gap-2">
								<Badge tone="outline">{s.email}</Badge>
								<Badge tone={s.access === 'write' ? 'navy' : 'sun'}>{accessText(s.access)}</Badge>
								<Badge tone={stateTone[s.state]} data-testid="share-state">
									{stateText[s.state]()}
								</Badge>
							</div>
							{#if s.state === 'declined'}
								<p class="text-ink-soft">{m.sharing_declined_hint()}</p>
							{/if}
						</div>
						<form
							method="POST"
							action="?/revoke"
							use:enhance={askFirst(ask, {
								title: m.sharing_revoke_confirm_title(),
								description: m.sharing_revoke_confirm_body({
									email: s.email,
									folder: s.folderPath
								}),
								action: m.sharing_revoke(),
								danger: true
							})}
						>
							<input type="hidden" name="id" value={s.id} />
							<Button type="submit" data-variant="danger">{m.sharing_revoke()}</Button>
						</form>
					</Card>
				{/each}
			</ul>
		{/if}
	</section>

	<section class="flex flex-col gap-6" aria-labelledby="received-shares">
		<h2 id="received-shares" class="text-3xl">{m.sharing_received_title()}</h2>
		{#if data.pending.length === 0 && data.received.length === 0}
			<p class="text-lg text-ink-muted">{m.sharing_received_empty()}</p>
		{:else}
			<ul class="flex flex-col gap-4">
				{#each data.pending as p (p.id)}
					<Card
						as="li"
						tone="selection"
						class="flex flex-wrap items-center justify-between gap-4"
						data-testid="received-pending"
					>
						<div class="flex min-w-0 flex-col gap-2">
							<span class="flex items-center gap-2 text-xl font-semibold wrap-anywhere">
								<SharedFolderIcon kind="share" decorative class="size-5 shrink-0 text-navy" />
								{p.folderName}
							</span>
							<div class="flex flex-wrap gap-2">
								<Badge tone="outline">{m.shared_by({ owner: p.ownerName })}</Badge>
								<Badge tone={p.access === 'write' ? 'navy' : 'sun'}>{accessText(p.access)}</Badge>
								<Badge tone="sun" data-testid="received-state">{m.shared_pending_title()}</Badge>
							</div>
						</div>
						<!-- Accepting and declining stay on "Shared with me", next to the folder's skills. -->
						<Button data-variant="primary">
							{#snippet render({ props })}
								<a {...props} type={undefined} href={resolve('/(notebook)/shared')}>
									{m.sharing_received_answer()}
								</a>
							{/snippet}
						</Button>
					</Card>
				{/each}
				{#each data.received as r (r.shareId)}
					<Card
						as="li"
						class="flex flex-wrap items-center justify-between gap-4"
						data-testid="received-share"
					>
						<div class="flex min-w-0 flex-col gap-2">
							<span class="flex items-center gap-2 text-xl font-semibold wrap-anywhere">
								<SharedFolderIcon kind="share" decorative class="size-5 shrink-0 text-navy" />
								{readablePath(r.path)}
							</span>
							<div class="flex flex-wrap gap-2">
								<Badge tone="outline">{m.shared_by({ owner: r.ownerName })}</Badge>
								<Badge tone={r.access === 'write' ? 'navy' : 'sun'}>{accessText(r.access)}</Badge>
								<Badge tone="navy" data-testid="received-state">
									{m.sharing_state_accepted()}
								</Badge>
							</div>
						</div>
						<div class="flex flex-wrap gap-2">
							<Button data-variant="secondary">
								{#snippet render({ props })}
									<a
										{...props}
										type={undefined}
										href={resolve('/(notebook)/folder/[...path]', {
											path: encodeNotePath(r.path)
										})}
									>
										{m.shared_open()}
									</a>
								{/snippet}
							</Button>
							<form
								method="POST"
								action="?/leave"
								use:enhance={askFirst(ask, {
									title: m.shared_leave_confirm_title(),
									description: m.shared_leave_confirm_body({ name: r.mount }),
									action: m.shared_leave(),
									danger: true
								})}
							>
								<input type="hidden" name="id" value={r.shareId} />
								<Button type="submit" data-variant="ghost">{m.shared_leave()}</Button>
							</form>
						</div>
					</Card>
				{/each}
			</ul>
		{/if}
	</section>
</div>

<AlertDialog controller={ask.controller}>
	<AlertDialogBackdrop />
	<AlertDialogContent data-testid="confirm-dialog">
		{#snippet children(state: DialogContentState<Question>)}
			<AlertDialogTitle>{state.payload?.title}</AlertDialogTitle>
			<AlertDialogDescription>{state.payload?.description}</AlertDialogDescription>
			<div class="flex flex-wrap gap-3">
				<AlertDialogClose data-variant="secondary">{m.common_cancel()}</AlertDialogClose>
				<AlertDialogClose
					value="confirm"
					data-variant={state.payload?.danger ? 'danger' : 'primary'}
				>
					{state.payload?.action}
				</AlertDialogClose>
			</div>
		{/snippet}
	</AlertDialogContent>
</AlertDialog>
