<script lang="ts">
	import { untrack } from 'svelte';
	import { superForm } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';
	import { enhance as enhanceAction } from '$app/forms';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import { resolve } from '$app/paths';
	import { encodeNotePath } from '#lib/notes/href.ts';
	import Sparkles from '@lucide/svelte/icons/sparkles';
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
	import { newSkillSchema } from '#lib/schemas/settings.ts';
	import Alert from '#lib/components/ui/Alert.svelte';
	import Badge from '#lib/components/ui/Badge.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import Card from '#lib/components/ui/Card.svelte';
	import {
		Field,
		FieldControl,
		FieldDescription,
		FieldError,
		FieldLabel
	} from '@ui-sdk/svelte/field';
	import { Input } from '@ui-sdk/svelte/input';
	import Spinner from '#lib/components/ui/Spinner.svelte';
	import type { PageProps } from './$types';

	let { data, form: result }: PageProps = $props();

	const { form, errors, enhance, submitting } = superForm(
		untrack(() => data.form),
		{ validators: zod4Client(newSkillSchema), resetForm: false }
	);

	const ask = createConfirm<Question>();

	const reset = $derived(result && 'reset' in result ? result.reset : null);
	const editError = $derived(result && 'editError' in result ? result.editError : null);
</script>

<svelte:head>
	<title>{m.settings_tab_skills()} · {PUBLIC_APP_NAME}</title>
</svelte:head>

<div class="flex flex-col gap-14">
	<p class="text-lg text-ink-soft">{m.skills_intro()}</p>

	<section class="flex flex-col gap-6" aria-labelledby="own-skills">
		<h2 id="own-skills" class="text-3xl">{m.skills_own_title()}</h2>
		{#if data.own.length === 0}
			<p class="text-lg text-ink-muted">{m.skills_own_empty()}</p>
		{:else}
			<ul class="flex flex-col gap-4">
				{#each data.own as skill (skill.path)}
					<Card as="li" class="flex flex-col gap-2" data-testid="skill-card">
						<div class="flex flex-wrap items-center gap-3">
							<a
								href={resolve('/(notebook)/notes/[...path]', {
									path: encodeNotePath(skill.path ?? '')
								})}
								class="inline-flex min-h-11 items-center text-2xl font-semibold underline-offset-4 hover:underline"
							>
								{skill.name}
							</a>
							<Badge tone={skill.kind === 'folder' ? 'outline' : 'sun'}>
								{skill.folder ? m.skills_for_folder({ folder: skill.folder }) : m.skills_general()}
							</Badge>
						</div>
						<p class="text-ink-soft">{skill.description}</p>
					</Card>
				{/each}
			</ul>
		{/if}
	</section>

	<Card padding="lg" class="flex flex-col gap-8">
		<h2 class="flex items-center gap-3 text-2xl">
			<Sparkles aria-hidden="true" class="size-6 text-navy" />
			{m.skills_new_title()}
		</h2>
		<form method="POST" action="?/create" use:enhance class="flex flex-col gap-8">
			<Field invalid={!!$errors.title}>
				<FieldLabel>{m.skills_new_name()}</FieldLabel>
				<FieldDescription>{m.skills_new_name_hint()}</FieldDescription>
				<Input name="title" maxlength={80} required class="max-w-field" bind:value={$form.title} />
				{#if $errors.title?.includes('storage_full')}
					<FieldError match>{m.storage_full()}</FieldError>
				{:else if $errors.title}
					<FieldError match>{m.skills_new_name_invalid()}</FieldError>
				{/if}
			</Field>
			<Field>
				<FieldLabel>{m.skills_new_description()}</FieldLabel>
				<FieldDescription>{m.skills_new_description_hint()}</FieldDescription>
				<Input
					name="description"
					maxlength={300}
					required
					class="max-w-field-long"
					bind:value={$form.description}
				/>
			</Field>
			<!-- A native select: the form also works before the page's scripts load. -->
			<Field>
				<FieldLabel>{m.skills_new_folder()}</FieldLabel>
				<FieldDescription>{m.skills_new_folder_hint()}</FieldDescription>
				<FieldControl>
					{#snippet render({ props })}
						<select {...props} name="folder" class="max-w-field" bind:value={$form.folder}>
							<option value="">{m.skills_general()}</option>
							{#each data.folders as folder (folder)}
								<option value={folder}>{folder}</option>
							{/each}
						</select>
					{/snippet}
				</FieldControl>
			</Field>
			<div>
				<Button data-variant="primary" type="submit" disabled={$submitting}>
					{#if $submitting}<Spinner size="sm" decorative />{/if}
					{m.skills_new_create()}
				</Button>
			</div>
		</form>
	</Card>

	<section class="flex flex-col gap-6" aria-labelledby="base-skills">
		<div class="flex flex-col gap-2">
			<h2 id="base-skills" class="text-3xl">{m.skills_base_title()}</h2>
			<p class="text-lg text-ink-soft">{m.skills_base_intro()}</p>
		</div>
		{#if reset}
			<Alert kind="success">{m.skills_base_reset_done({ name: reset })}</Alert>
		{/if}
		<ul class="flex flex-col gap-4">
			{#each data.base as skill (skill.name)}
				<li
					class="flex flex-col gap-4 rounded-control border border-line bg-surface px-6 py-4"
					data-testid="base-skill"
				>
					<details>
						<summary class="cursor-pointer">
							<span class="text-xl font-semibold">{skill.name}</span>
							<Badge
								tone={skill.copyPath ? 'navy' : 'outline'}
								class="ms-2 align-middle"
								data-testid="base-skill-state"
							>
								{skill.copyPath ? m.skills_base_edited() : m.skills_base_default()}
							</Badge>
							<span class="block text-ink-soft">{skill.description}</span>
						</summary>
						{#if skill.copyPath}
							<p class="mt-4 font-semibold">{m.skills_base_default_text()}</p>
						{/if}
						<!-- Sanitised on the server by the note renderer. -->
						<!-- eslint-disable-next-line svelte/no-at-html-tags -->
						<div class="prose-note prose mt-4">{@html skill.html}</div>
					</details>
					{#if skill.newerDefault}
						<Alert kind="info" data-testid="base-skill-newer">{m.skills_base_newer()}</Alert>
					{/if}
					{#if editError?.name === skill.name}
						<Alert kind="error">
							{editError.code === 'limit'
								? m.limit_notes({ max: editError.max })
								: m.storage_full()}
						</Alert>
					{/if}
					<div class="flex flex-wrap gap-3">
						{#if skill.copyPath}
							<Button data-variant="secondary">
								{#snippet render({ props })}
									<a
										{...props}
										type={undefined}
										href={resolve('/(notebook)/notes/[...path]', {
											path: encodeNotePath(skill.copyPath ?? '')
										})}
									>
										{m.skills_base_open_copy()}
									</a>
								{/snippet}
							</Button>
							<form
								method="POST"
								action="?/reset"
								use:enhanceAction={askFirst(ask, {
									title: m.skills_base_reset_confirm_title({ name: skill.name }),
									description: m.skills_base_reset_confirm_body(),
									action: m.skills_base_reset(),
									danger: true
								})}
							>
								<input type="hidden" name="name" value={skill.name} />
								<Button type="submit" data-variant="ghost">{m.skills_base_reset()}</Button>
							</form>
						{:else}
							<form method="POST" action="?/edit" use:enhanceAction>
								<input type="hidden" name="name" value={skill.name} />
								<Button type="submit" data-variant="secondary">{m.skills_base_edit()}</Button>
							</form>
						{/if}
					</div>
				</li>
			{/each}
		</ul>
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
