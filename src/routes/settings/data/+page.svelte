<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import Download from '@lucide/svelte/icons/download';
	import Upload from '@lucide/svelte/icons/upload';
	import Mail from '@lucide/svelte/icons/mail';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import { m } from '#lib/paraglide/messages.js';
	import Alert from '#lib/components/ui/Alert.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import Card from '#lib/components/ui/Card.svelte';
	import Checkbox from '#lib/components/ui/Checkbox.svelte';
	import Spinner from '#lib/components/ui/Spinner.svelte';
	import { Field, FieldControl, FieldLabel } from '@ui-sdk/svelte/field';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let importing = $state(false);
	let overwrite = $state(false);
	let marketing = $derived(data.marketing);
	let releases = $derived(data.releases);

	const outcome = $derived(form && 'outcome' in form ? form.outcome : undefined);
	const errorText = (code: string) =>
		({
			missing: m.data_import_missing(),
			not_zip: m.data_import_not_zip(),
			too_large: m.data_import_too_large({ mb: data.maxMegabytes }),
			too_many: m.data_import_too_many(),
			limited: m.rate_limited()
		})[code] ?? m.data_import_not_zip();
</script>

<svelte:head>
	<title>{m.settings_tab_data()} · {PUBLIC_APP_NAME}</title>
</svelte:head>

<div class="flex flex-col gap-10">
	<!-- First on the page: the one place to give or withdraw the consent to tips and news. -->
	<Card padding="lg" class="flex flex-col gap-5" id="emails" data-testid="emails-card">
		<h2 class="flex items-center gap-3 text-2xl">
			<Mail aria-hidden="true" class="size-6 text-navy" />
			{m.data_emails_title()}
		</h2>
		<p class="text-lg text-ink-soft">{m.data_emails_body()}</p>
		{#if data.providerName && !data.marketing}
			<Alert kind="info" data-testid="provider-consent">
				{m.data_emails_provider({ provider: data.providerName })}
			</Alert>
		{/if}
		<form method="POST" action="?/emails" use:enhance class="flex flex-col gap-4">
			<Checkbox
				name="marketing"
				label={m.login_marketing()}
				description={m.data_emails_marketing_hint()}
				bind:checked={marketing}
			/>
			<Checkbox
				name="releases"
				label={m.data_emails_releases()}
				description={m.data_emails_releases_hint()}
				bind:checked={releases}
			/>
			<div>
				<Button type="submit" data-variant="secondary" data-testid="emails-save">
					{m.data_emails_save()}
				</Button>
			</div>
			<p role="status" class="font-semibold text-navy">
				{#if form && 'emailsSaved' in form}{m.data_emails_saved()}{/if}
			</p>
		</form>
	</Card>

	<Card padding="lg" class="flex flex-col gap-5">
		<h2 class="flex items-center gap-3 text-2xl">
			<Download aria-hidden="true" class="size-6 text-navy" />
			{m.data_export_title()}
		</h2>
		<p class="text-lg text-ink-soft">{m.data_export_body()}</p>
		{#if data.exportLimited}
			<Alert kind="error" data-testid="rate-limited">{m.rate_limited()}</Alert>
		{/if}
		<form method="POST" action={resolve('/export/notebook.zip')}>
			<Button data-variant="primary" type="submit" data-testid="export-zip">
				{m.data_export_action()}
			</Button>
		</form>
		<p class="text-ink-muted">{m.data_export_note()}</p>
	</Card>

	<Card padding="lg" class="flex flex-col gap-5">
		<h2 class="flex items-center gap-3 text-2xl">
			<Upload aria-hidden="true" class="size-6 text-navy" />
			{m.data_import_title()}
		</h2>
		<p class="text-lg text-ink-soft">{m.data_import_body({ mb: data.maxMegabytes })}</p>

		{#if outcome?.kind === 'done'}
			<Alert kind="success" title={m.data_import_done()}>
				<p>
					{m.data_import_counts({
						created: outcome.result.created,
						updated: outcome.result.updated,
						skipped: outcome.result.skipped
					})}
				</p>
				{#if outcome.result.limitReached}
					<p class="mt-2 font-semibold" data-testid="limit-alert">{m.data_import_limit()}</p>
				{/if}
				{#if outcome.result.storageFull}
					<p class="mt-2 font-semibold" data-testid="storage-full-alert">
						{m.data_import_storage_full()}
					</p>
				{/if}
				{#if outcome.result.tooLarge.length > 0}
					<details class="mt-2" data-testid="import-too-large">
						<summary class="cursor-pointer">
							{m.data_import_too_large_notes({
								count: outcome.result.tooLarge.length,
								kb: data.maxNoteKb
							})}
						</summary>
						<ul class="mt-2 list-disc pl-6 text-ink-soft">
							{#each outcome.result.tooLarge.slice(0, 50) as name (name)}<li>{name}</li>{/each}
						</ul>
					</details>
				{/if}
				{#if outcome.result.busy?.length}
					<details class="mt-2" data-testid="import-busy">
						<summary class="cursor-pointer">
							{m.data_import_busy({ count: outcome.result.busy.length })}
						</summary>
						<ul class="mt-2 list-disc pl-6 text-ink-soft">
							{#each outcome.result.busy.slice(0, 50) as name (name)}<li>{name}</li>{/each}
						</ul>
					</details>
				{/if}
				{#if outcome.result.ignored.length > 0}
					<details class="mt-2">
						<summary class="cursor-pointer">
							{m.data_import_ignored({ count: outcome.result.ignored.length })}
						</summary>
						<ul class="mt-2 list-disc pl-6 text-ink-soft">
							{#each outcome.result.ignored.slice(0, 50) as name (name)}<li>{name}</li>{/each}
						</ul>
					</details>
				{/if}
			</Alert>
		{:else if outcome?.kind === 'error'}
			<Alert kind="error">{errorText(outcome.code)}</Alert>
		{/if}

		<form
			method="POST"
			action="?/import"
			enctype="multipart/form-data"
			class="flex flex-col gap-5"
			use:enhance={() => {
				importing = true;
				return async ({ update }) => {
					await update();
					importing = false;
				};
			}}
		>
			<!-- A native file field: the ui-sdk File Input opens its picker only once hydrated. -->
			<Field>
				<FieldLabel>{m.data_import_file()}</FieldLabel>
				<FieldControl>
					{#snippet render({ props })}
						<input
							{...props}
							type="file"
							name="archive"
							accept=".zip,application/zip"
							required
							data-testid="import-file"
							class="max-w-field px-3 file:mr-4 file:min-h-9 file:rounded-control file:border file:border-line-strong file:bg-surface file:px-3 file:text-button file:font-semibold hover:file:bg-wash"
						/>
					{/snippet}
				</FieldControl>
			</Field>
			<Checkbox
				name="overwrite"
				label={m.data_import_overwrite()}
				description={m.data_import_overwrite_hint()}
				bind:checked={overwrite}
			/>
			<div>
				<Button
					data-variant="primary"
					type="submit"
					disabled={importing}
					data-testid="import-submit"
				>
					{#if importing}<Spinner size="sm" decorative />{/if}
					{m.data_import_action()}
				</Button>
			</div>
		</form>
	</Card>

	<Card padding="lg" class="flex flex-col gap-5" data-testid="delete-account-card">
		<h2 class="flex items-center gap-3 text-2xl">
			<Trash2 aria-hidden="true" class="size-6 text-danger" />
			{m.delete_title()}
		</h2>
		<p class="text-lg text-ink-soft">{m.data_delete_body()}</p>
		<div>
			<Button data-variant="secondary">
				{#snippet render({ props })}
					<a
						{...props}
						type={undefined}
						href={resolve('/settings/data/delete')}
						data-testid="delete-account-link"
					>
						{m.data_delete_action()}
					</a>
				{/snippet}
			</Button>
		</div>
	</Card>
</div>
