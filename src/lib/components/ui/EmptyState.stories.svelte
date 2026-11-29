<script module lang="ts">
	import Plug from '@lucide/svelte/icons/plug';
	import { Button } from '@ui-sdk/svelte/button';
	import preview from '#storybook/preview.ts';
	import { m } from '#lib/paraglide/messages.js';
	import EmptyState from './EmptyState.svelte';

	const { Story } = preview.meta({ component: EmptyState, args: { title: '' } });
</script>

{#snippet plug()}<Plug aria-hidden="true" class="size-8" />{/snippet}

{#snippet start()}<Button data-variant="primary">{m.landing_cta_start()}</Button>{/snippet}

<Story name="With an icon and a button" args={{ icon: plug, children: start }}>
	{#snippet template(args)}
		<EmptyState {...args} title={m.notes_empty_title()} description={m.notes_empty_body()} />
	{/snippet}
</Story>
<Story name="Text only">
	{#snippet template(args)}
		<EmptyState
			{...args}
			title={m.settings_folders_empty()}
			description={m.settings_folders_empty_body()}
		/>
	{/snippet}
</Story>
<Story name="Title only">
	{#snippet template(args)}
		<EmptyState {...args} title={m.settings_passkeys_empty()} />
	{/snippet}
</Story>
<Story name="Long text">
	{#snippet template(args)}
		<EmptyState {...args} title={m.notes_conflict_title()} description={m.storage_full()} />
	{/snippet}
</Story>
<Story name="English" args={{ icon: plug, children: start }} globals={{ locale: 'en' }}>
	{#snippet template(args)}
		<EmptyState {...args} title={m.notes_empty_title()} description={m.notes_empty_body()} />
	{/snippet}
</Story>
