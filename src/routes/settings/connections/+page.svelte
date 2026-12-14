<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import RecentSignInSteps from '#lib/components/recent-sign-in/RecentSignInSteps.svelte';
	import { superForm } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import Check from '@lucide/svelte/icons/check';
	import KeyRound from '@lucide/svelte/icons/key-round';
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
	import { formatDateTime, formatRelative } from '#lib/format.ts';
	import { apiTokenSchema, manualClientSchema } from '#lib/schemas/auth.ts';
	import { REDIRECT_PRESETS, redirectLines } from '#lib/oauth-clients.ts';
	import Plus from '@lucide/svelte/icons/plus';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import ScopeFields from '#lib/components/ScopeFields.svelte';
	import FolderPath from '#lib/components/notes/FolderPath.svelte';
	import ConnectionGuide from '#lib/components/guides/ConnectionGuide.svelte';
	import {
		GUIDE_CLIENTS,
		isGuideClient,
		renamedGuide,
		type GuideClient
	} from '#lib/onboarding/clients.ts';
	import { connectionGuide, guideName } from '#lib/onboarding/guides.ts';
	import RadioCard from '#lib/components/ui/RadioCard.svelte';
	import { Textarea } from '@ui-sdk/svelte/textarea';
	import Alert from '#lib/components/ui/Alert.svelte';
	import Badge from '#lib/components/ui/Badge.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import Card from '#lib/components/ui/Card.svelte';
	import CopyField from '#lib/components/ui/CopyField.svelte';
	import {
		Field,
		FieldDescription,
		FieldError,
		FieldLabel,
		FieldLegend,
		FieldSet
	} from '@ui-sdk/svelte/field';
	import { Input } from '@ui-sdk/svelte/input';
	import Spinner from '#lib/components/ui/Spinner.svelte';
	import type { RecentAnswer } from '#lib/server/admin/recent-sign-in.ts';
	import RecentSignInDialog from '#lib/components/recent-sign-in/RecentSignInDialog.svelte';
	import { guarded, RecentSignIn } from '#lib/components/recent-sign-in/recent-sign-in.svelte.ts';
	import ConnectionEdit from './ConnectionEdit.svelte';
	import type { PageProps } from './$types';
	import type { ClientMessage, EditOutcome, TokenMessage } from './+page.server';

	let { data, form: actionForm }: PageProps = $props();

	// An edit that adds access waits for this window when the sign-in is not recent.
	const recent = new RecentSignIn(
		untrack(() => data.signIn.freshUntil),
		untrack(() => data.signIn.freshMinutes)
	);
	const editOutcome = $derived(
		actionForm && 'edit' in actionForm ? (actionForm as EditOutcome) : null
	);
	const recentAnswer = $derived(
		actionForm && 'recent' in actionForm ? (actionForm.recent as RecentAnswer) : null
	);
	/** The connection whose edit is open, from `?edit=`, so the edit works without scripts. */
	const editing = $derived(page.url.searchParams.get('edit'));
	const saved = $derived(page.url.searchParams.get('saved'));
	const editHref = (id: string) =>
		`${resolve('/settings/connections')}?edit=${id}#connection-${id}`;

	let hydrated = $state(false);
	onMount(() => (hydrated = true));
	let tokenFormElement = $state<HTMLFormElement>();
	let clientFormElement = $state<HTMLFormElement>();

	/**
	 * Creating a token or a client adds access, so it needs a recent sign-in: the window opens
	 * before the post when the page knows the sign-in is old, and after it when the server
	 * finds it old (the same form posts again once the person confirms).
	 */
	function recentFirst(element: () => HTMLFormElement | undefined) {
		return {
			onSubmit: async ({ cancel }: { cancel: () => void }) => {
				if (!(await recent.ensure())) cancel();
			},
			onUpdated: async ({ form: answered }: { form: { message?: { kind?: string } } }) => {
				if (answered.message?.kind !== 'reauth') return;
				recent.expire();
				if (await recent.confirm()) element()?.requestSubmit();
			}
		};
	}

	const {
		form,
		errors,
		enhance: tokenEnhance,
		submitting,
		message
	} = superForm<typeof data.tokenForm.data, TokenMessage>(
		untrack(() => data.tokenForm),
		{
			validators: zod4Client(apiTokenSchema),
			resetForm: true,
			...recentFirst(() => tokenFormElement)
		}
	);

	const {
		form: clientForm,
		errors: clientErrors,
		enhance: clientEnhance,
		submitting: clientSubmitting,
		message: clientMessage
	} = superForm<typeof data.clientForm.data, ClientMessage>(
		untrack(() => data.clientForm),
		{
			validators: zod4Client(manualClientSchema),
			resetForm: true,
			...recentFirst(() => clientFormElement)
		}
	);

	/**
	 * The last answer of a manual-client action: the values to copy once, or a notice. Rotate
	 * and delete answer in the action result, create in the form's message; both come from the
	 * server, so a plain form post without JavaScript shows them too.
	 */
	const clientResult = $derived(
		(actionForm as { clientAction?: ClientMessage } | null)?.clientAction ?? $clientMessage ?? null
	);

	function addPreset(uri: string) {
		const lines = redirectLines($clientForm.redirectUris);
		if (!lines.includes(uri)) $clientForm.redirectUris = [...lines, uri].join('\n');
	}

	const ask = createConfirm<Question>();

	/** Rotate and delete: confirm first; the answer arrives as the action result. */
	function clientAction(question: Question): SubmitFunction {
		return async ({ cancel }) => {
			if (!(await ask(question))) return cancel();
			// An older create message must not show again once the action result goes.
			$clientMessage = undefined;
			return ({ update }) => update();
		};
	}

	/**
	 * A new secret is new access: a recent sign-in first (the window), then the question, and
	 * the window again when the server finds the sign-in old.
	 */
	function rotateAction(question: Question): SubmitFunction {
		const submit = guarded(recent, ask, question);
		return async (input) => {
			const after = await submit(input);
			if (after) $clientMessage = undefined;
			return after;
		};
	}

	const authMethodLabel = (method: string) =>
		method === 'client_secret_post'
			? m.settings_client_auth_post()
			: m.settings_client_auth_basic();

	const active = $derived(data.connections.filter((c) => c.status === 'active'));
	const assistants = $derived(active.filter((c) => c.kind === 'oauth'));
	const tokens = $derived(active.filter((c) => c.kind === 'api_token'));
	const revoked = $derived(data.connections.filter((c) => c.status === 'revoked'));

	/**
	 * The assistant whose guide is open, from `?assistant=` (an old guide name opens the guide
	 * that replaced it), Claude without one: plain links, so
	 * the choice works without JavaScript, and the page's server data is not loaded again when
	 * it changes.
	 */
	const chosen = $derived.by((): GuideClient => {
		const value = page.url.searchParams.get('assistant') ?? '';
		return isGuideClient(value) ? value : (renamedGuide(value) ?? 'claude');
	});
	const guide = $derived(connectionGuide(chosen, data.guide));
	const choiceHref = (client: GuideClient) =>
		`${resolve('/settings/connections')}?assistant=${client}#connect-assistant`;
	const createHref = { token: '#token-new', client: '#client-new' };
</script>

<svelte:head>
	<title>{m.settings_tab_connections()} · {PUBLIC_APP_NAME}</title>
</svelte:head>

{#snippet connectionCard(c: (typeof data.connections)[number])}
	<Card
		as="li"
		id="connection-{c.id}"
		class="flex scroll-mt-6 flex-col gap-4"
		data-testid="connection-card"
	>
		<div class="flex flex-wrap items-start justify-between gap-4">
			<div class="flex min-w-0 flex-col gap-2">
				<h3 class="text-2xl break-words">{c.name}</h3>
				<div class="flex flex-wrap gap-2">
					{#if c.kind === 'oauth' && c.clientName}
						<Badge tone="outline">{c.clientName}</Badge>
					{/if}
					{#if c.kind === 'api_token' && c.tokenHint}
						<Badge tone="outline">…{c.tokenHint}</Badge>
					{/if}
					<Badge tone={c.access === 'write' ? 'navy' : 'sun'}>
						{c.access === 'write' ? m.connect_access_write() : m.connect_access_read()}
					</Badge>
					<!-- Null means all folders, an empty list none. -->
					<Badge tone="outline">
						<span class="min-w-0 wrap-anywhere" data-testid="connection-folders">
							{#if !c.folders}
								{m.connect_folders_all()}
							{:else}
								{#each c.folders as folder, i (i)}
									{i > 0 ? ', ' : ''}{#if folder}<FolderPath
											{...folder}
										/>{:else}{m.activity_folder_gone()}{/if}
								{:else}
									{m.settings_no_folders()}
								{/each}
							{/if}
						</span>
					</Badge>
				</div>
			</div>
			{#if c.status === 'active'}
				<div class="flex flex-wrap gap-3">
					{#if editing !== c.id}
						<Button data-variant="secondary">
							{#snippet render({ props })}
								<!-- eslint-disable svelte/no-navigation-without-resolve -- built with resolve() -->
								<a
									{...props}
									type={undefined}
									href={editHref(c.id)}
									data-sveltekit-replacestate
									data-testid="connection-edit-open"
								>
									{m.settings_edit()}<span class="sr-only"> {c.name}</span>
								</a>
								<!-- eslint-enable svelte/no-navigation-without-resolve -->
							{/snippet}
						</Button>
					{/if}
					<form
						method="POST"
						action="?/revoke"
						use:enhance={askFirst(ask, {
							title: m.settings_revoke_confirm_title(),
							description: m.settings_revoke_confirm_body({ name: c.name }),
							action: m.settings_revoke(),
							danger: true
						})}
					>
						<input type="hidden" name="id" value={c.id} />
						<Button type="submit" data-variant="danger">{m.settings_revoke()}</Button>
					</form>
				</div>
			{/if}
		</div>
		{#if saved === c.id && editing !== c.id}
			<Alert kind="success" data-testid="connection-edit-saved">{m.settings_edit_saved()}</Alert>
		{/if}
		<p class="text-ink-muted">
			{#if c.status === 'revoked' && c.revokedAt}
				{m.settings_revoked_on({ date: formatDateTime(c.revokedAt) })}
			{:else if c.lastUsedAt}
				{m.settings_last_used({ when: formatRelative(c.lastUsedAt) })}
			{:else}
				{m.settings_never_used()}
			{/if}
			· {m.settings_created_on({ date: formatDateTime(c.createdAt) })}
		</p>
		{#if c.status === 'active' && editing === c.id}
			<ConnectionEdit
				connection={c}
				folderList={data.folders}
				hiddenShares={data.hiddenShares}
				{recent}
				freshMinutes={data.signIn.freshMinutes}
				email={data.signIn.email}
				outcome={editOutcome?.edit.id === c.id ? editOutcome : null}
				{recentAnswer}
			/>
		{/if}
	</Card>
{/snippet}

{#snippet recentWithoutScripts()}
	<!-- Without scripts there is no window: the steps of the recent sign-in show here. -->
	<Card padding="lg" class="flex flex-col gap-5" data-testid="recent-sign-in-card">
		<h4 class="flex items-center gap-3 text-xl">
			<ShieldCheck aria-hidden="true" class="size-6 text-navy" />
			{m.instance_reauth_title()}
		</h4>
		<p class="text-lg text-ink-soft">{m.admin_reauth_dialog_body()}</p>
		<RecentSignInSteps email={data.signIn.email} hasPasskey={false} answer={recentAnswer} />
	</Card>
{/snippet}

{#snippet revokedList()}
	<details class="flex flex-col gap-4" data-testid="revoked-connections">
		<summary class="cursor-pointer py-2 text-xl font-semibold">
			{m.settings_revoked_title({ count: revoked.length })}
		</summary>
		<ul class="mt-5 flex flex-col gap-5 opacity-75">
			{#each revoked as c (c.id)}
				{@render connectionCard(c)}
			{/each}
		</ul>
	</details>
{/snippet}

<div class="flex flex-col gap-14">
	<!-- A new token or client without a recent sign-in, and no edit open: the steps show once, here. -->
	{#if !hydrated && !editing && ($message?.kind === 'reauth' || clientResult?.kind === 'reauth' || recentAnswer)}
		{@render recentWithoutScripts()}
	{/if}
	{#if assistants.length > 0}
		<section class="flex flex-col gap-6" aria-labelledby="assistants-title">
			<div class="flex flex-col gap-2">
				<h2 id="assistants-title" class="text-3xl">{m.settings_assistants_title()}</h2>
				<p class="text-lg text-ink-soft">{m.settings_assistants_intro()}</p>
			</div>
			<ul class="flex flex-col gap-5">
				{#each assistants as c (c.id)}
					{@render connectionCard(c)}
				{/each}
			</ul>
			{#if revoked.length > 0}
				{@render revokedList()}
			{/if}
		</section>
	{/if}

	<section
		id="connect-assistant"
		class="flex scroll-mt-6 flex-col gap-6"
		aria-labelledby="connect-title"
		data-testid="settings-guide"
	>
		<div class="flex flex-col gap-2">
			<h2 id="connect-title" class="text-3xl">{m.settings_guide_title()}</h2>
			<p class="text-lg text-ink-soft">{m.settings_guide_intro()}</p>
		</div>
		<ul aria-label={m.settings_guide_choose()} class="flex flex-wrap gap-2">
			{#each GUIDE_CLIENTS as client (client)}
				{@const current = chosen === client}
				<li>
					<!-- eslint-disable svelte/no-navigation-without-resolve -- built with resolve() above -->
					<a
						href={choiceHref(client)}
						aria-current={current ? 'true' : undefined}
						data-sveltekit-reset="false"
						data-sveltekit-replacestate
						class={[
							'inline-flex min-h-11 items-center gap-2 rounded-control border px-4 text-button font-semibold transition-colors sm:min-h-10',
							current
								? 'border-navy bg-selection text-ink'
								: 'border-line-strong bg-surface hover:bg-wash'
						]}
					>
						{#if current}<Check aria-hidden="true" class="size-4" strokeWidth={2.5} />{/if}
						{guideName(client)}
					</a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				</li>
			{/each}
		</ul>
		<ConnectionGuide
			{guide}
			connectorUrl={data.guide.connectorUrl}
			level={3}
			guideHref={choiceHref}
			{createHref}
		/>
	</section>

	<section class="flex flex-col gap-6" aria-labelledby="tokens-title">
		<div class="flex flex-col gap-2">
			<h2 id="tokens-title" class="text-3xl">{m.settings_tokens_title()}</h2>
			<p class="text-lg text-ink-soft">{m.settings_tokens_intro()}</p>
		</div>

		{#if tokens.length > 0}
			<ul class="flex flex-col gap-5">
				{#each tokens as c (c.id)}
					{@render connectionCard(c)}
				{/each}
			</ul>
		{/if}

		{#if $message?.kind === 'limit'}
			<Alert kind="error" data-testid="limit-alert">
				{m.limit_assistants({ max: $message.max })}
			</Alert>
		{/if}
		{#if $message?.kind === 'created'}
			<Alert kind="success" title={m.settings_token_created({ name: $message.name })}>
				<div class="flex flex-col gap-4">
					<p>{m.settings_token_once()}</p>
					<CopyField value={$message.token} label={m.settings_token_label()} />
					<p class="text-ink-soft">
						{m.settings_token_usage({ url: data.connectorUrl })}
					</p>
				</div>
			</Alert>
		{/if}

		<Card id="token-new" padding="lg" class="flex scroll-mt-6 flex-col gap-8">
			<h3 class="flex items-center gap-3 text-2xl">
				<KeyRound aria-hidden="true" class="size-6 text-navy" />
				{m.settings_token_new()}
			</h3>
			<p class="text-ink-soft">{m.settings_create_recent({ minutes: data.signIn.freshMinutes })}</p>
			<form
				method="POST"
				action="?/createToken"
				use:tokenEnhance
				bind:this={tokenFormElement}
				class="flex flex-col gap-8"
			>
				<Field invalid={!!$errors.name}>
					<FieldLabel>{m.settings_token_name()}</FieldLabel>
					<FieldDescription>{m.settings_token_name_hint()}</FieldDescription>
					<Input
						name="name"
						maxlength={60}
						required
						autocomplete="off"
						class="max-w-field"
						bind:value={$form.name}
					/>
					{#if $errors.name}<FieldError match>{m.connect_name_invalid()}</FieldError>{/if}
				</Field>
				<ScopeFields
					bind:access={$form.access}
					bind:folders={$form.folders}
					bind:folderIds={$form.folderIds}
					folderList={data.folders}
					folderError={Boolean($errors.folderIds)}
				/>
				<div>
					<Button data-variant="primary" type="submit" disabled={$submitting}>
						{#if $submitting}<Spinner size="sm" decorative />{/if}
						{m.settings_token_create()}
					</Button>
				</div>
			</form>
		</Card>
	</section>

	<section class="flex flex-col gap-6" aria-labelledby="clients-title">
		<div class="flex flex-col gap-2">
			<h2 id="clients-title" class="text-3xl">{m.settings_clients_title()}</h2>
			<p class="text-lg text-ink-soft">{m.settings_clients_intro()}</p>
			<p class="text-lg">
				<a
					href={resolve('/ligar/[client]', { client: 'gemini-enterprise' })}
					class="font-semibold underline underline-offset-4"
				>
					{m.site_guide_link({ client: 'Gemini Enterprise' })}
				</a>
			</p>
		</div>

		<!-- Keyed on the result, so each new one mounts afresh and is announced again. -->
		{#key clientResult}
			{#if clientResult?.kind === 'sheet'}
				{@const sheet = clientResult.sheet}
				<Alert
					kind="success"
					title={clientResult.rotated
						? m.settings_client_rotated({ name: clientResult.name })
						: m.settings_client_created({ name: clientResult.name })}
					data-testid="client-sheet"
				>
					<div class="flex flex-col gap-5">
						<p class="font-semibold">{m.settings_client_secret_once()}</p>
						<p>{m.settings_client_fill()}</p>
						<CopyField value={sheet.clientId} label={m.settings_client_id()} />
						<CopyField value={sheet.clientSecret} label={m.settings_client_secret()} />
						<CopyField
							value={sheet.authorizationUrl}
							label={m.settings_client_authorization_url()}
						/>
						<CopyField value={sheet.tokenUrl} label={m.settings_client_token_url()} />
						<CopyField value={sheet.scopes} label={m.settings_client_scopes()} />
						<CopyField value={sheet.resource} label={m.settings_client_resource()} />
						<p>
							{m.settings_client_auth_value({ method: authMethodLabel(sheet.authMethod) })}
							{m.settings_client_pkce()}
						</p>
					</div>
				</Alert>
			{:else if clientResult?.kind === 'deleted'}
				<Alert kind="success">{m.settings_client_deleted({ name: clientResult.name })}</Alert>
			{:else if clientResult?.kind === 'limit'}
				<Alert kind="error">{m.settings_client_limit()}</Alert>
			{:else if clientResult?.kind === 'not_found'}
				<Alert kind="error">{m.settings_client_not_found()}</Alert>
			{:else if clientResult?.kind === 'failed'}
				<Alert kind="error">{m.settings_client_failed()}</Alert>
			{/if}
		{/key}

		{#if data.clients.length > 0}
			<ul class="flex flex-col gap-5">
				{#each data.clients as c (c.clientId)}
					<Card as="li" class="flex flex-col gap-4" data-testid="client-card">
						<div class="flex flex-wrap items-start justify-between gap-4">
							<div class="flex min-w-0 flex-col gap-2">
								<h3 class="text-2xl break-words">{c.name}</h3>
								<div class="flex flex-wrap gap-2">
									<Badge tone="outline">{authMethodLabel(c.authMethod)}</Badge>
								</div>
							</div>
							<div class="flex flex-wrap gap-3">
								<form
									method="POST"
									action="?/rotateClient"
									use:enhance={rotateAction({
										title: m.settings_client_rotate_confirm_title(),
										description: m.settings_client_rotate_confirm_body({ name: c.name }),
										action: m.settings_client_rotate()
									})}
								>
									<input type="hidden" name="clientId" value={c.clientId} />
									<Button type="submit" data-variant="secondary">
										{m.settings_client_rotate()}<span class="sr-only"> {c.name}</span>
									</Button>
								</form>
								<form
									method="POST"
									action="?/deleteClient"
									use:enhance={clientAction({
										title: m.settings_client_delete_confirm_title(),
										description: m.settings_client_delete_confirm_body({ name: c.name }),
										action: m.settings_client_delete(),
										danger: true
									})}
								>
									<input type="hidden" name="clientId" value={c.clientId} />
									<Button type="submit" data-variant="danger">
										{m.settings_client_delete()}<span class="sr-only"> {c.name}</span>
									</Button>
								</form>
							</div>
						</div>
						<p class="font-mono break-all text-ink-soft">{c.clientId}</p>
						<ul class="flex flex-col gap-1 text-ink-soft">
							{#each c.redirectUris as uri (uri)}
								<li class="break-all">{uri}</li>
							{/each}
						</ul>
						{#if c.createdAt}
							<p class="text-ink-muted">
								{m.settings_client_created_on({ date: formatDateTime(c.createdAt) })}
							</p>
						{/if}
					</Card>
				{/each}
			</ul>
		{/if}

		<Card id="client-new" padding="lg" class="flex scroll-mt-6 flex-col gap-8">
			<h3 class="flex items-center gap-3 text-2xl">
				<ShieldCheck aria-hidden="true" class="size-6 text-navy" />
				{m.settings_client_new()}
			</h3>
			<p class="text-ink-soft">{m.settings_create_recent({ minutes: data.signIn.freshMinutes })}</p>
			<form
				method="POST"
				action="?/createClient"
				use:clientEnhance
				bind:this={clientFormElement}
				class="flex flex-col gap-8"
			>
				<Field invalid={!!$clientErrors.name}>
					<FieldLabel>{m.settings_client_name()}</FieldLabel>
					<FieldDescription>{m.settings_client_name_hint()}</FieldDescription>
					<Input
						name="name"
						maxlength={60}
						required
						autocomplete="off"
						class="max-w-field"
						bind:value={$clientForm.name}
					/>
					{#if $clientErrors.name}<FieldError match>{m.connect_name_invalid()}</FieldError>{/if}
				</Field>
				<Field invalid={!!$clientErrors.redirectUris}>
					<FieldLabel>{m.settings_client_redirects()}</FieldLabel>
					<FieldDescription>{m.settings_client_redirects_hint()}</FieldDescription>
					<Textarea
						name="redirectUris"
						rows={3}
						required
						spellcheck="false"
						autocomplete="off"
						class="max-w-field-long font-mono"
						bind:value={$clientForm.redirectUris}
					/>
					<div class="flex flex-wrap gap-3">
						{#each REDIRECT_PRESETS as preset (preset.id)}
							<Button
								data-variant="secondary"
								onclick={() => addPreset(preset.uri)}
								data-testid="redirect-preset-{preset.id}"
							>
								<Plus aria-hidden="true" class="size-4" />
								{m.settings_client_preset({ name: preset.name })}
							</Button>
						{/each}
					</div>
					{#if $clientErrors.redirectUris}
						<FieldError match>
							{$clientErrors.redirectUris.includes('refused')
								? m.settings_client_redirects_refused()
								: m.settings_client_redirects_invalid()}
						</FieldError>
					{/if}
				</Field>
				<details class="flex flex-col gap-4">
					<summary class="cursor-pointer py-2 text-xl font-semibold">
						{m.settings_client_advanced()}
					</summary>
					<FieldSet class="mt-4">
						<FieldLegend>{m.settings_client_auth_label()}</FieldLegend>
						<div class="grid max-w-choices gap-4 sm:grid-cols-2">
							<RadioCard
								name="authMethod"
								value="client_secret_basic"
								title={m.settings_client_auth_basic()}
								description={m.settings_client_auth_basic_hint()}
								bind:group={$clientForm.authMethod}
							/>
							<RadioCard
								name="authMethod"
								value="client_secret_post"
								title={m.settings_client_auth_post()}
								description={m.settings_client_auth_post_hint()}
								bind:group={$clientForm.authMethod}
							/>
						</div>
					</FieldSet>
				</details>
				<div>
					<Button data-variant="primary" type="submit" disabled={$clientSubmitting}>
						{#if $clientSubmitting}<Spinner size="sm" decorative />{/if}
						{m.settings_client_create()}
					</Button>
				</div>
			</form>
		</Card>
	</section>

	{#if assistants.length === 0 && revoked.length > 0}
		{@render revokedList()}
	{/if}
</div>

<RecentSignInDialog {recent} email={data.signIn.email} hasPasskey={data.signIn.hasPasskey} />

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
