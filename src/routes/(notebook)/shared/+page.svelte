<script lang="ts">
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import Users from '@lucide/svelte/icons/users';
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
	import { encodeNotePath } from '#lib/notes/href.ts';
	import { folderName, readablePath } from '#lib/notes/mount-path.ts';
	import { folderOf } from '#lib/notes/tree.ts';
	import SharedFolderIcon from '#lib/components/notes/SharedFolderIcon.svelte';
	import { askFirst, type Question } from '#lib/confirm.ts';
	import Alert from '#lib/components/ui/Alert.svelte';
	import Badge from '#lib/components/ui/Badge.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import Card from '#lib/components/ui/Card.svelte';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const ask = createConfirm<Question>();

	/** After a refusal the page reads the set again, so the next accept carries its new fingerprint. */
	const refreshOnRefusal: SubmitFunction =
		() =>
		({ update }) =>
			update({ refreshAll: true });

	const answered = $derived(form && 'answered' in form ? form.answered : undefined);

	/** Where an accepted folder is, with the name it has there when that is another one. */
	function acceptedText(name: string, path: string): string {
		const mount = folderName(path);
		const folder = readablePath(folderOf(path));
		if (folder === '') {
			return mount === name
				? m.shared_accepted({ name })
				: m.shared_accepted_named({ name, mount });
		}
		return mount === name
			? m.shared_accepted_inside({ name, folder })
			: m.shared_accepted_inside_named({ name, folder, mount });
	}
</script>

<svelte:head>
	<title>{m.shared_title()} · {PUBLIC_APP_NAME}</title>
</svelte:head>

<div class="flex flex-col gap-8">
	<header class="flex flex-col gap-3">
		<h1 class="text-4xl sm:text-5xl">{m.shared_title()}</h1>
		<p class="text-lg text-ink-soft">{m.shared_intro()}</p>
	</header>

	{#if form && 'changed' in form && form.changed}
		<Alert kind="error">{m.shared_skills_changed()}</Alert>
	{/if}
	{#if form && 'busy' in form && form.busy}
		<Alert kind="error" data-testid="share-busy">{m.notes_action_busy()}</Alert>
	{/if}
	{#if answered?.kind === 'accepted'}
		<Alert kind="success" data-testid="share-answered">
			{acceptedText(answered.name, answered.path)}
		</Alert>
	{:else if answered?.kind === 'declined'}
		<Alert kind="success" data-testid="share-answered">
			{m.shared_declined({ name: answered.name })}
		</Alert>
	{/if}

	{#if data.pending.length > 0}
		<section class="flex flex-col gap-4" aria-labelledby="shared-pending">
			<h2 id="shared-pending" class="text-3xl">{m.shared_pending_title()}</h2>
			<p class="text-lg text-ink-soft">{m.shared_pending_intro()}</p>
			<ul class="flex flex-col gap-4">
				{#each data.pending as p (p.id)}
					<Card
						as="li"
						tone="selection"
						class="flex flex-wrap items-start justify-between gap-4"
						data-testid="pending-share"
					>
						<div class="flex min-w-0 flex-col gap-2">
							<h3 class="flex items-center gap-2 text-2xl break-words">
								<SharedFolderIcon kind="share" decorative class="size-6 shrink-0 text-navy" />
								<span class="min-w-0 wrap-anywhere">{p.folderName}</span>
							</h3>
							<p class="wrap-anywhere text-ink-soft">
								{m.shared_pending_from({ owner: p.ownerName, email: p.ownerEmail })}
							</p>
							<div class="flex flex-wrap gap-2">
								<Badge tone={p.access === 'write' ? 'navy' : 'sun'}>
									{p.access === 'write' ? m.sharing_access_write() : m.sharing_access_read()}
								</Badge>
							</div>
						</div>
						<div class="flex flex-wrap gap-2">
							<form method="POST" action="?/acceptShare" use:enhance>
								<input type="hidden" name="id" value={p.id} />
								<Button data-variant="primary" type="submit" data-testid="accept-share">
									{m.shared_accept()}
								</Button>
							</form>
							<form
								method="POST"
								action="?/declineShare"
								use:enhance={askFirst(ask, {
									title: m.shared_decline_confirm_title(),
									description: m.shared_decline_confirm_body({
										name: p.folderName,
										owner: p.ownerName
									}),
									action: m.shared_decline()
								})}
							>
								<input type="hidden" name="id" value={p.id} />
								<Button type="submit" data-variant="secondary" data-testid="decline-share">
									{m.shared_decline()}
								</Button>
							</form>
						</div>
					</Card>
				{/each}
			</ul>
		</section>
	{/if}

	{#if data.mounts.length === 0 && data.pending.length === 0}
		<EmptyState title={m.shared_empty()} description={m.shared_empty_body()}>
			{#snippet icon()}<Users aria-hidden="true" class="size-8" />{/snippet}
			<Button data-variant="secondary">
				{#snippet render({ props })}
					<a {...props} type={undefined} href={resolve('/settings/sharing')}>
						{m.shared_empty_action()}
					</a>
				{/snippet}
			</Button>
		</EmptyState>
	{:else if data.mounts.length > 0}
		{#if data.pending.length > 0}
			<h2 class="text-3xl">{m.shared_accepted_title()}</h2>
		{/if}
		<ul class="flex flex-col gap-6">
			{#each data.mounts as mt (mt.shareId)}
				<Card as="li" class="flex flex-col gap-5" data-testid="shared-card">
					<div class="flex flex-wrap items-start justify-between gap-4">
						<div class="flex min-w-0 flex-col gap-2">
							<h2 class="flex items-center gap-2 text-2xl break-words">
								<SharedFolderIcon kind="share" decorative class="size-6 shrink-0 text-navy" />
								<span class="min-w-0 wrap-anywhere">{readablePath(mt.path)}</span>
							</h2>
							<div class="flex flex-wrap gap-2">
								<Badge tone="outline">{m.shared_by({ owner: mt.ownerName })}</Badge>
								<Badge tone={mt.access === 'write' ? 'navy' : 'sun'}>
									{mt.access === 'write' ? m.sharing_access_write() : m.sharing_access_read()}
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
											path: encodeNotePath(mt.path)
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
									description: m.shared_leave_confirm_body({ name: mt.mount }),
									action: m.shared_leave(),
									danger: true
								})}
							>
								<input type="hidden" name="id" value={mt.shareId} />
								<Button type="submit" data-variant="ghost">{m.shared_leave()}</Button>
							</form>
						</div>
					</div>

					{#if mt.skills}
						<div class="flex flex-col gap-4 rounded-card border border-line bg-wash p-5">
							{#if mt.skills.accepted}
								{#if mt.skills.items.length > 0}
									<p class="font-semibold">
										{m.shared_skills_active({ count: mt.skills.items.length })}
									</p>
								{/if}
								{#if mt.skills.playbooks.length > 0}
									<p class="font-semibold">
										{m.shared_playbooks_active({ count: mt.skills.playbooks.length })}
									</p>
								{/if}
							{:else}
								{#if mt.skills.items.length > 0}
									<p class="font-semibold">
										{m.shared_skills_pending({
											count: mt.skills.items.length,
											owner: mt.ownerName
										})}
									</p>
								{/if}
								{#if mt.skills.playbooks.length > 0}
									<p class="font-semibold">
										{m.shared_playbooks_pending({
											count: mt.skills.playbooks.length,
											owner: mt.ownerName
										})}
									</p>
								{/if}
								{#if mt.skills.items.length > 0}
									<p class="text-ink-soft">{m.shared_skills_why()}</p>
								{/if}
							{/if}
							<ul class="flex flex-col gap-3">
								{#each mt.skills.items as skill (skill.path)}
									<li>
										<details class="rounded-control border border-line bg-surface px-4 py-3">
											<summary class="cursor-pointer">
												<span class="font-semibold">{skill.name}</span>
												<span class="block text-ink-soft">{skill.description}</span>
											</summary>
											<p class="mt-3 text-ink-soft">{m.shared_skills_source()}</p>
											<pre
												class="mt-2 font-mono text-base break-words whitespace-pre-wrap"
												data-testid="skill-source">{skill.source}</pre>
										</details>
									</li>
								{/each}
								{#each mt.skills.playbooks as playbook (playbook.path)}
									<li>
										<details class="rounded-control border border-line bg-surface px-4 py-3">
											<summary class="cursor-pointer">
												<span class="font-semibold">{playbook.name}</span>
												<span class="block wrap-anywhere text-ink-soft">
													{readablePath(playbook.path)}
												</span>
											</summary>
											<p class="mt-3 text-ink-soft">{m.shared_skills_source()}</p>
											<pre
												class="mt-2 font-mono text-base break-words whitespace-pre-wrap"
												data-testid="playbook-source">{playbook.source}</pre>
										</details>
									</li>
								{/each}
							</ul>
							{#if !mt.skills.accepted}
								<form method="POST" action="?/accept" use:enhance={refreshOnRefusal}>
									<input type="hidden" name="id" value={mt.shareId} />
									<input type="hidden" name="fingerprint" value={mt.skills.fingerprint} />
									<Button data-variant="primary" type="submit" data-testid="accept-skills">
										{#if mt.skills.playbooks.length === 0}
											{m.shared_skills_accept()}
										{:else if mt.skills.items.length === 0}
											{m.shared_playbooks_accept({ count: mt.skills.playbooks.length })}
										{:else}
											{m.shared_skills_and_playbooks_accept({ count: mt.skills.playbooks.length })}
										{/if}
									</Button>
								</form>
							{/if}
						</div>
					{/if}
				</Card>
			{/each}
		</ul>
	{/if}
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
