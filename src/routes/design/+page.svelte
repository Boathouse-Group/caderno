<script lang="ts">
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import BookOpen from '@lucide/svelte/icons/book-open';
	import Check from '@lucide/svelte/icons/check';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import EyeOff from '@lucide/svelte/icons/eye-off';
	import PencilLine from '@lucide/svelte/icons/pencil-line';
	import Plug from '@lucide/svelte/icons/plug';
	import Search from '@lucide/svelte/icons/search';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import X from '@lucide/svelte/icons/x';
	import {
		AlertDialog,
		AlertDialogBackdrop,
		AlertDialogClose,
		AlertDialogContent,
		AlertDialogDescription,
		AlertDialogTitle,
		AlertDialogTrigger
	} from '@ui-sdk/svelte/alert-dialog';
	import {
		Dialog,
		DialogBackdrop,
		DialogClose,
		DialogContent,
		DialogDescription,
		DialogTitle,
		DialogTrigger
	} from '@ui-sdk/svelte/dialog';
	import { Button } from '@ui-sdk/svelte/button';
	import {
		Field,
		FieldControl,
		FieldDescription,
		FieldError,
		FieldLabel,
		FieldLegend,
		FieldSet
	} from '@ui-sdk/svelte/field';
	import { Input, InputGroup } from '@ui-sdk/svelte/input';
	import { Textarea } from '@ui-sdk/svelte/textarea';
	import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/svelte/tooltip';
	import { m } from '#lib/paraglide/messages.js';
	import Alert from '#lib/components/ui/Alert.svelte';
	import Badge from '#lib/components/ui/Badge.svelte';
	import Card from '#lib/components/ui/Card.svelte';
	import Checkbox from '#lib/components/ui/Checkbox.svelte';
	import CopyField from '#lib/components/ui/CopyField.svelte';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import { folderItems } from '#lib/notes/folder-items.ts';
	import LocaleSwitch from '#lib/components/LocaleSwitch.svelte';
	import Logo from '#lib/components/ui/Logo.svelte';
	import RadioCard from '#lib/components/ui/RadioCard.svelte';
	import {
		Select,
		SelectContent,
		SelectItem,
		SelectItemIndicator,
		SelectTrigger,
		SelectValue
	} from '@ui-sdk/svelte/select';
	import Spinner from '#lib/components/ui/Spinner.svelte';

	const sources = {
		'ui-sdk': { tone: 'navy', label: m.design_source_ui_sdk },
		native: { tone: 'outline', label: m.design_source_native },
		ours: { tone: 'sun', label: m.design_source_ours }
	} as const;

	// Every part of the app and where it comes from, in the order of decision 0059's list.
	const parts: { name: string; source: keyof typeof sources; use: () => string }[] = [
		{ name: 'Button', source: 'ui-sdk', use: m.design_part_button },
		{ name: 'Tooltip', source: 'ui-sdk', use: m.design_part_tooltip },
		{ name: 'Dialog, Alert Dialog', source: 'ui-sdk', use: m.design_part_dialog },
		{ name: 'Field', source: 'ui-sdk', use: m.design_part_field },
		{ name: 'Input, Input Group, Textarea', source: 'ui-sdk', use: m.design_part_input },
		{ name: 'Select', source: 'ui-sdk', use: m.design_part_select },
		{ name: 'Menu', source: 'ui-sdk', use: m.notes_sort },
		{ name: 'Checkbox, RadioCard', source: 'native', use: m.design_part_checkbox },
		{ name: 'select, number, file', source: 'native', use: m.design_part_field_controls },
		{ name: 'details, summary', source: 'native', use: m.design_part_details },
		{ name: 'button type="submit"', source: 'native', use: m.design_part_submit },
		{ name: 'input (trap)', source: 'native', use: m.design_part_trap },
		{ name: 'Card, Badge, Alert, EmptyState, Spinner', source: 'ours', use: m.design_part_card },
		{ name: 'Logo, live region', source: 'ours', use: m.design_part_logo },
		{ name: 'CopyField, CreateDialog', source: 'ours', use: m.design_part_compose },
		{ name: 'LocaleSwitch', source: 'ours', use: m.design_part_locale },
		{ name: 'NoteEditor, NoteTree', source: 'ours', use: m.design_part_editor }
	];

	// Token names, shown as they are written in code.
	const palette = [
		{ token: 'paper', swatch: 'bg-paper' },
		{ token: 'surface', swatch: 'bg-surface' },
		{ token: 'ink', swatch: 'bg-ink' },
		{ token: 'ink-soft', swatch: 'bg-ink-soft' },
		{ token: 'ink-muted', swatch: 'bg-ink-muted' },
		{ token: 'sky', swatch: 'bg-sky' },
		{ token: 'sky-hover', swatch: 'bg-sky-hover' },
		{ token: 'navy', swatch: 'bg-navy' },
		{ token: 'navy-hover', swatch: 'bg-navy-hover' },
		{ token: 'on-navy-soft', swatch: 'bg-on-navy-soft' },
		{ token: 'sun', swatch: 'bg-sun' },
		{ token: 'sun-hover', swatch: 'bg-sun-hover' },
		{ token: 'selection', swatch: 'bg-selection' },
		{ token: 'wash', swatch: 'bg-wash' },
		{ token: 'line', swatch: 'bg-line' },
		{ token: 'line-strong', swatch: 'bg-line-strong' },
		{ token: 'danger', swatch: 'bg-danger' },
		{ token: 'danger-hover', swatch: 'bg-danger-hover' },
		{ token: 'danger-soft', swatch: 'bg-danger-soft' },
		{ token: 'mark-same', swatch: 'bg-mark-same' },
		{ token: 'mark-partly', swatch: 'bg-mark-partly' },
		{ token: 'mark-no', swatch: 'bg-mark-no' }
	];

	let access = $state('write');
	let folders = $state<string[]>(['a']);
	let agreed = $state(true);
	let email = $state('');
	let notes = $state('');
	let folder = $state('Projects');
	let seats = $state(3);
	const choices = folderItems([
		{ path: 'Projects' },
		{ path: 'Projects/Kitchen' },
		{ path: 'Diary' }
	]);
	let chosen = $state<string | null>('Projects');
</script>

<svelte:head>
	<title>{m.design_page_title()} · {PUBLIC_APP_NAME}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

{#snippet section(title: string)}
	<h2 class="border-b border-line pb-2 text-3xl">{title}</h2>
{/snippet}

<div class="mx-auto flex w-full max-w-6xl flex-col gap-16 px-4 py-14 sm:px-8">
	<header class="flex flex-col gap-3">
		<h1 class="text-5xl">{m.design_page_title()}</h1>
		<p class="text-xl text-ink-soft">{m.design_intro()}</p>
		<p class="max-w-3xl text-lg text-ink-soft">{m.design_parts_intro()}</p>
	</header>

	<section class="flex flex-col gap-6" data-testid="design-parts">
		{@render section(m.design_parts())}
		<div>
			<table class="w-full border-collapse text-left text-base break-words">
				<caption class="sr-only">{m.design_parts_caption()}</caption>
				<thead>
					<tr class="border-b border-line-strong">
						<th scope="col" class="px-3 py-2 font-semibold">{m.design_parts_part()}</th>
						<th scope="col" class="px-3 py-2 font-semibold">{m.design_parts_source()}</th>
						<th scope="col" class="px-3 py-2 font-semibold">{m.design_parts_use()}</th>
					</tr>
				</thead>
				<tbody>
					{#each parts as part (part.name)}
						<tr class="border-b border-line align-top" data-source={part.source}>
							<th scope="row" class="px-3 py-3 font-semibold">{part.name}</th>
							<td class="px-3 py-3">
								<Badge tone={sources[part.source].tone}>{sources[part.source].label()}</Badge>
							</td>
							<td class="px-3 py-3 text-ink-soft">{part.use()}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>

	<section class="flex flex-col gap-6">
		{@render section(m.design_palette())}
		<ul class="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
			{#each palette as color (color.token)}
				<li class="flex flex-col gap-2">
					<span class={['h-20 rounded-card border border-line', color.swatch]}></span>
					<code class="text-base">{color.token}</code>
				</li>
			{/each}
		</ul>
		<div class="flex flex-wrap gap-6">
			<span class="size-16 rounded-check border border-line bg-surface"></span>
			<span class="size-16 rounded-tag border border-line bg-surface"></span>
			<span class="size-16 rounded-control border border-line bg-surface"></span>
			<span class="size-16 rounded-card border border-line bg-surface shadow-card"></span>
		</div>
	</section>

	<section class="flex flex-col gap-6">
		{@render section(m.design_typography())}
		<p class="font-display text-6xl font-semibold">{m.design_sample_heading()}</p>
		<p class="font-display text-4xl font-semibold">{m.design_sample_heading()}</p>
		<p class="font-display text-2xl font-semibold">{m.design_sample_heading()}</p>
		<p class="max-w-2xl text-xl">{m.design_sample_body()}</p>
		<p class="max-w-2xl text-lg text-ink-soft">{m.design_sample_body()}</p>
		<p class="max-w-2xl text-base text-ink-muted">{m.design_sample_body()}</p>
	</section>

	<section id="buttons" class="flex flex-col gap-6">
		{@render section(m.design_buttons())}
		<div class="flex flex-wrap items-center gap-4">
			<Button data-variant="primary">{m.common_save()}</Button>
			<Button data-variant="secondary">{m.common_cancel()}</Button>
			<Button data-variant="ghost">{m.nav_sign_out()}</Button>
			<Button data-variant="danger">{m.common_reload()}</Button>
			<Button data-variant="primary" disabled>{m.common_save()}</Button>
		</div>
		<div class="flex flex-wrap items-center gap-4">
			<Button data-variant="primary" data-size="sm">{m.landing_cta_start()}</Button>
			<Button data-variant="secondary" data-size="sm">{m.landing_cta_how()}</Button>
			<Button data-variant="ghost" data-size="sm">{m.nav_sign_out()}</Button>
			<Button data-variant="danger" data-size="sm">{m.common_reload()}</Button>
			<Button data-variant="primary" data-size="sm">
				{#snippet render({ props })}<a {...props} type={undefined} href="#buttons">
						{m.nav_notes()}
					</a>{/snippet}
			</Button>
			<Button data-variant="ghost" data-size="icon" aria-label={m.common_close()}>
				<X aria-hidden="true" />
			</Button>
		</div>
		<div class="flex flex-wrap items-center gap-4">
			<span class="rounded-card bg-sky p-4">
				<Button data-variant="navy">{m.common_save()}</Button>
			</span>
			<span class="rounded-card bg-navy p-4 [--focus-ring:2px_solid_var(--color-paper)]">
				<Button data-variant="sun">{m.common_save()}</Button>
			</span>
		</div>
		<div class="flex flex-wrap items-center gap-4">
			<Tooltip type="label">
				<TooltipTrigger
					data-variant="primary"
					data-size="icon"
					aria-label={m.design_tooltip_edit()}
				>
					<PencilLine aria-hidden="true" />
				</TooltipTrigger>
				<TooltipContent side="bottom">{m.design_tooltip_edit()}</TooltipContent>
			</Tooltip>
			<Tooltip type="label">
				<TooltipTrigger data-variant="ghost" data-size="icon" aria-label={m.design_tooltip_read()}>
					<BookOpen aria-hidden="true" class="text-navy" />
				</TooltipTrigger>
				<TooltipContent side="bottom">{m.design_tooltip_read()}</TooltipContent>
			</Tooltip>
		</div>
	</section>

	<section class="flex flex-col gap-6" data-testid="design-toggles">
		{@render section(m.design_toggles())}
		<p class="max-w-3xl text-lg text-ink-soft">{m.design_toggles_hint()}</p>
		<div class="flex flex-wrap items-center gap-4">
			<Button data-variant="secondary" data-size="sm" aria-pressed="true">
				<EyeOff aria-hidden="true" class="size-4" />
				{m.settings_folder_private()}
			</Button>
			<Button data-variant="secondary" data-size="sm" aria-pressed="false">
				<ShieldCheck aria-hidden="true" class="size-4" />
				{m.settings_folder_protected()}
			</Button>
			<LocaleSwitch />
		</div>
		<details class="max-w-xl rounded-control border border-line bg-surface px-5 py-3">
			<summary class="cursor-pointer text-base font-semibold">{m.design_disclosure()}</summary>
			<p class="mt-3 text-base">{m.design_sample_body()}</p>
		</details>
	</section>

	<section class="flex flex-col gap-6">
		{@render section(m.design_cards())}
		<div class="grid gap-8 md:grid-cols-3">
			<Card>
				<h3 class="text-2xl">{m.landing_step_1_title()}</h3>
				<p class="mt-2 text-lg text-ink-soft">{m.landing_step_1_body()}</p>
			</Card>
			<Card tone="navy">
				<h3 class="text-2xl">{m.landing_step_2_title()}</h3>
				<p class="mt-2 text-lg text-on-navy-soft">{m.landing_step_2_body()}</p>
			</Card>
			<Card tone="selection" shadow="none">
				<h3 class="text-2xl">{m.landing_step_3_title()}</h3>
				<p class="mt-2 text-lg">{m.landing_step_3_body()}</p>
			</Card>
		</div>
	</section>

	<section class="flex flex-col gap-6">
		{@render section(m.design_forms())}
		<div class="grid gap-10 lg:grid-cols-2">
			<div class="flex flex-col gap-6">
				<InputGroup>
					<Search aria-hidden="true" />
					<Input type="search" aria-label={m.search_label()} placeholder={m.search_title()} />
				</InputGroup>
				<Field>
					<FieldLabel>{m.login_email_label()}</FieldLabel>
					<FieldDescription>{m.login_sent_hint()}</FieldDescription>
					<Input type="email" placeholder={m.login_email_placeholder()} bind:value={email} />
				</Field>
				<Field invalid>
					<FieldLabel>{m.connect_name_label()}</FieldLabel>
					<Input />
					<FieldError match>{m.connect_name_invalid()}</FieldError>
				</Field>
				<Field>
					<FieldLabel>{m.notes_editor_label()}</FieldLabel>
					<Textarea bind:value={notes} />
				</Field>
			</div>
			<div class="flex flex-col gap-6">
				<FieldSet>
					<FieldLegend>{m.connect_access_label()}</FieldLegend>
					<div class="grid gap-4 sm:grid-cols-2">
						<RadioCard
							name="design-access"
							value="read"
							title={m.connect_access_read()}
							description={m.connect_access_read_hint()}
							bind:group={access}
						>
							{#snippet icon()}<BookOpen aria-hidden="true" class="size-5" />{/snippet}
						</RadioCard>
						<RadioCard
							name="design-access"
							value="write"
							title={m.connect_access_write()}
							description={m.connect_access_write_hint()}
							bind:group={access}
						>
							{#snippet icon()}<PencilLine aria-hidden="true" class="size-5" />{/snippet}
						</RadioCard>
					</div>
				</FieldSet>
				<FieldSet>
					<FieldLegend>{m.connect_folders_pick()}</FieldLegend>
					<FieldDescription>{m.connect_folders_recent()}</FieldDescription>
					<div class="flex flex-col gap-1">
						<Checkbox value="a" label="Projects" bind:group={folders}>
							{#snippet aside()}
								<span class="text-base text-ink-muted">{m.connect_folder_notes({ count: 1 })}</span>
							{/snippet}
						</Checkbox>
						<Checkbox value="b" label="Projects/Kitchen" bind:group={folders}>
							{#snippet aside()}
								<span class="text-base text-ink-muted">{m.connect_folder_notes({ count: 4 })}</span>
							{/snippet}
						</Checkbox>
					</div>
				</FieldSet>
				<Checkbox
					label={m.connect_private_note()}
					description={m.landing_private_body()}
					bind:checked={agreed}
				/>
				<CopyField value="https://notes.example.com/mcp" label={m.notes_connector_label()} />
				<Field>
					<FieldLabel>{m.design_select_label()}</FieldLabel>
					<Select items={choices} bind:value={chosen}>
						<SelectTrigger>
							<SelectValue />
							<ChevronDown aria-hidden="true" />
						</SelectTrigger>
						<SelectContent>
							{#each choices as choice (choice.value)}
								<SelectItem value={choice.value}>
									{choice.label}
									<SelectItemIndicator><Check aria-hidden="true" /></SelectItemIndicator>
								</SelectItem>
							{/each}
						</SelectContent>
					</Select>
				</Field>
				<Field>
					<FieldLabel>{m.design_native_select_label()}</FieldLabel>
					<FieldDescription>{m.design_native_select_hint()}</FieldDescription>
					<FieldControl>
						{#snippet render({ props })}
							<select {...props} bind:value={folder}>
								<option value="Projects">Projects</option>
								<option value="Projects/Kitchen">Projects/Kitchen</option>
								<option value="Diary">Diary</option>
							</select>
						{/snippet}
					</FieldControl>
				</Field>
				<Field>
					<FieldLabel>{m.design_number_label()}</FieldLabel>
					<FieldControl>
						{#snippet render({ props })}
							<input {...props} type="number" min={1} max={50} bind:value={seats} />
						{/snippet}
					</FieldControl>
				</Field>
				<Field>
					<FieldLabel>{m.data_import_file()}</FieldLabel>
					<FieldControl>
						{#snippet render({ props })}
							<input
								{...props}
								type="file"
								accept=".zip,application/zip"
								class="px-3 file:mr-4 file:min-h-9 file:rounded-control file:border file:border-line-strong file:bg-surface file:px-3 file:text-button file:font-semibold hover:file:bg-wash"
							/>
						{/snippet}
					</FieldControl>
				</Field>
			</div>
		</div>
	</section>

	<section class="flex flex-col gap-6">
		{@render section(m.design_dialogs())}
		<div class="flex flex-wrap items-center gap-4">
			<Dialog>
				<DialogTrigger data-variant="secondary" data-testid="design-dialog">
					{m.design_dialog_open()}
				</DialogTrigger>
				<DialogBackdrop />
				<DialogContent>
					<DialogTitle>{m.design_dialog_title()}</DialogTitle>
					<DialogDescription>{m.design_dialog_body()}</DialogDescription>
					<div class="flex flex-wrap gap-4">
						<DialogClose data-variant="primary">{m.common_save()}</DialogClose>
						<DialogClose data-variant="ghost">{m.common_cancel()}</DialogClose>
					</div>
					<DialogClose data-variant="icon" aria-label={m.common_close()}>
						<X aria-hidden="true" />
					</DialogClose>
				</DialogContent>
			</Dialog>
			<AlertDialog>
				<AlertDialogTrigger data-variant="danger" data-testid="design-alert-dialog">
					{m.design_alert_dialog_open()}
				</AlertDialogTrigger>
				<AlertDialogBackdrop />
				<AlertDialogContent>
					<AlertDialogTitle>{m.design_alert_dialog_title()}</AlertDialogTitle>
					<AlertDialogDescription>{m.design_alert_dialog_body()}</AlertDialogDescription>
					<div class="flex flex-wrap gap-4">
						<AlertDialogClose data-variant="secondary">{m.common_cancel()}</AlertDialogClose>
						<AlertDialogClose data-variant="danger" value="confirm">
							{m.design_alert_dialog_confirm()}
						</AlertDialogClose>
					</div>
				</AlertDialogContent>
			</AlertDialog>
		</div>
	</section>

	<section class="flex flex-col gap-6">
		{@render section(m.design_badges())}
		<div class="flex flex-wrap gap-3">
			<Badge tone="sun">#sun</Badge>
			<Badge tone="navy">#navy</Badge>
			<Badge tone="outline">#outline</Badge>
			<Badge tone="danger">#danger</Badge>
		</div>
	</section>

	<section class="flex flex-col gap-6">
		{@render section(m.design_alerts())}
		<div class="flex flex-col gap-5">
			<Alert kind="info" title={m.login_sent_title()}>{m.login_sent_hint()}</Alert>
			<Alert kind="success">{m.notes_saved()}</Alert>
			<Alert kind="error" title={m.notes_conflict_title()}>
				{m.notes_conflict_body()}
				{#snippet actions()}
					<Button data-variant="secondary">{m.common_reload()}</Button>
				{/snippet}
			</Alert>
		</div>
	</section>

	<section class="flex flex-col gap-6">
		{@render section(m.design_feedback())}
		<div class="flex flex-wrap items-center gap-10">
			<Logo size="sm" />
			<Logo />
			<Logo size="lg" />
			<Logo size="lg" markOnly />
			<span class="rounded-card bg-ink p-4"><Logo on="ink" /></span>
			<span class="rounded-card bg-sky p-4"><Logo on="sky" /></span>
			<Spinner size="sm" />
			<Spinner />
			<Spinner size="lg" />
		</div>
	</section>

	<section class="flex flex-col gap-6">
		{@render section(m.design_empty())}
		<EmptyState title={m.notes_empty_title()} description={m.notes_empty_body()}>
			{#snippet icon()}<Plug aria-hidden="true" class="size-8" />{/snippet}
			<Button data-variant="primary">{m.landing_cta_start()}</Button>
		</EmptyState>
	</section>
</div>
