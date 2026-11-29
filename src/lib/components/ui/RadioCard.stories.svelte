<script module lang="ts">
	import BookOpen from '@lucide/svelte/icons/book-open';
	import PencilLine from '@lucide/svelte/icons/pencil-line';
	import { expect } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import { m } from '#lib/paraglide/messages.js';
	import RadioCard from './RadioCard.svelte';

	const { Story } = preview.meta({
		component: RadioCard,
		args: { name: 'access', value: 'read', title: '' }
	});
</script>

{#snippet read()}<BookOpen aria-hidden="true" class="size-5" />{/snippet}
{#snippet write()}<PencilLine aria-hidden="true" class="size-5" />{/snippet}

<!-- Two cards of one choice, as forms use them. -->
{#snippet pair(args: { group?: string; disabled?: boolean })}
	<fieldset class="grid max-w-choices gap-4 sm:grid-cols-2">
		<legend class="mb-3 text-lg font-semibold">{m.connect_access_label()}</legend>
		<RadioCard
			name="access"
			value="read"
			title={m.connect_access_read()}
			description={m.connect_access_read_hint()}
			icon={read}
			group={args.group}
		/>
		<RadioCard
			name="access"
			value="write"
			title={m.connect_access_write()}
			description={m.connect_access_write_hint()}
			icon={write}
			disabled={args.disabled}
			group={args.group}
		/>
	</fieldset>
{/snippet}

<Story
	name="A choice of two"
	args={{ group: 'read' }}
	template={pair}
	play={async ({ canvas, userEvent }) => {
		const write = canvas.getByRole('radio', { name: new RegExp(m.connect_access_write()) });
		await userEvent.click(write);
		await expect(write).toBeChecked();
		await expect(
			canvas.getByRole('radio', { name: new RegExp(m.connect_access_read()) })
		).not.toBeChecked();
	}}
/>
<Story name="Nothing chosen" args={{ group: undefined }} template={pair} />
<Story name="One disabled" args={{ group: 'read', disabled: true }} template={pair} />
<Story name="Long text" args={{ value: 'some' }}>
	{#snippet template(args)}
		<div class="max-w-sm">
			<RadioCard
				{...args}
				title={m.connect_folders_some()}
				description={`${m.connect_folders_some_hint()} ${m.connect_private_note()}`}
			/>
		</div>
	{/snippet}
</Story>
<Story name="English" args={{ group: 'write' }} template={pair} globals={{ locale: 'en' }} />
