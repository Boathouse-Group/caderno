<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import { Button } from '@ui-sdk/svelte/button';
	import { m } from '#lib/paraglide/messages.js';
	import Alert from '#lib/components/ui/Alert.svelte';
	import Card from '#lib/components/ui/Card.svelte';
	import ScopeFields from '#lib/components/ScopeFields.svelte';
	import type { ScopeChoice } from '#lib/notes/shared-folder.ts';
	import type { ConnectionSummary } from '#lib/server/connections.ts';
	import type { RecentAnswer } from '#lib/server/admin/recent-sign-in.ts';
	import RecentSignInSteps from '#lib/components/recent-sign-in/RecentSignInSteps.svelte';
	import {
		guarded,
		type RecentSignIn
	} from '#lib/components/recent-sign-in/recent-sign-in.svelte.ts';
	import { actionOn } from '#lib/action-url.ts';
	import type { EditOutcome } from './+page.server';

	/** The edit of one connection or token: the consent screen's choices, in its card. */
	interface Props {
		connection: ConnectionSummary;
		folderList: ScopeChoice[];
		/** Shared folders that are in a private folder now: this connection keeps those it was given. */
		hiddenShares: ScopeChoice[];
		recent: RecentSignIn;
		freshMinutes: number;
		email: string;
		/** The answer of the last edit post, when it was this connection's. */
		outcome: EditOutcome | null;
		/** The recent sign-in's last step, after a post without scripts. */
		recentAnswer: RecentAnswer | null;
	}

	let {
		connection,
		folderList,
		hiddenShares,
		recent,
		freshMinutes,
		email,
		outcome,
		recentAnswer
	}: Props = $props();

	const initial = untrack(() => connection);
	let access = $state(initial.access);
	let folders = $state<'all' | 'some'>(initial.folders ? 'some' : 'all');
	// A team space whose admin cut this connection off stays out of it.
	const choices = $derived([
		...folderList.filter((f) => !connection.hiddenFolderIds.includes(f.id)),
		...hiddenShares.filter((f) => connection.folderIds.includes(f.id))
	]);
	// Only folders still on offer: the others are gone, private now, or no longer shared.
	let folderIds = $state(
		initial.folderIds.filter((id) => untrack(() => choices).some((f) => f.id === id))
	);

	/** The server decides too; this only opens the window before the post. */
	function addsAccess(): boolean {
		const before = connection;
		if (access === 'write' && before.access === 'read') return true;
		if (before.folders === null) return false;
		if (folders === 'all') return true;
		return folderIds.some((id) => !before.folderIds.includes(id));
	}

	let hydrated = $state(false);
	onMount(() => (hydrated = true));

	const cancelHref = $derived(`${resolve('/settings/connections')}#connection-${connection.id}`);
</script>

<!-- Without scripts there is no window: the steps of the recent sign-in show here. -->
{#if !hydrated && (outcome?.reauth || recentAnswer)}
	<Card padding="lg" class="flex flex-col gap-5" data-testid="recent-sign-in-card">
		<h4 class="flex items-center gap-3 text-xl">
			<ShieldCheck aria-hidden="true" class="size-6 text-navy" />
			{m.instance_reauth_title()}
		</h4>
		<p class="text-lg text-ink-soft">{m.admin_reauth_dialog_body()}</p>
		<RecentSignInSteps {email} hasPasskey={false} answer={recentAnswer} />
	</Card>
{/if}

<form
	method="POST"
	action={actionOn(page.url, 'edit')}
	use:enhance={guarded(recent, undefined, undefined, addsAccess)}
	class="flex flex-col gap-8 border-t border-line pt-6"
	data-testid="connection-edit"
	novalidate
>
	<input type="hidden" name="id" value={connection.id} />
	<div class="flex flex-col gap-2">
		<h4 class="text-xl font-semibold">{m.settings_edit_title()}</h4>
		<p class="text-ink-soft">{m.settings_edit_more_access({ minutes: freshMinutes })}</p>
	</div>
	<ScopeFields
		bind:access
		bind:folders
		bind:folderIds
		folderList={choices}
		folderError={outcome?.edit.error === 'invalid' && folders === 'some'}
	/>
	{#if outcome?.edit.error === 'folders'}
		<Alert kind="error">{m.settings_edit_folder_gone()}</Alert>
	{:else if outcome?.edit.error === 'gone'}
		<Alert kind="error">{m.settings_edit_gone()}</Alert>
	{/if}
	<div class="flex flex-wrap gap-3">
		<Button data-variant="primary" type="submit" data-testid="connection-edit-save">
			{m.common_save()}
		</Button>
		<Button data-variant="secondary">
			{#snippet render({ props })}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- built with resolve() above -->
				<a {...props} type={undefined} href={cancelHref}>{m.common_cancel()}</a>
			{/snippet}
		</Button>
	</div>
</form>
