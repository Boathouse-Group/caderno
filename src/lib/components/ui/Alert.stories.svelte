<script module lang="ts">
	import { Button } from '@ui-sdk/svelte/button';
	import preview from '#storybook/preview.ts';
	import { text } from '#storybook/snippets.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Alert from './Alert.svelte';

	// Texts come from the messages at render time, so they follow the language.
	const { Story } = preview.meta({
		component: Alert,
		args: { kind: 'info', children: text(m.login_sent_hint) }
	});
</script>

{#snippet reload()}
	<Button data-variant="secondary">{m.common_reload()}</Button>
{/snippet}

<Story name="Info">
	{#snippet template(args)}
		<Alert {...args} title={m.login_sent_title()} />
	{/snippet}
</Story>
<Story name="Success" args={{ kind: 'success', children: text(m.notes_saved) }} />
<Story name="Error" args={{ kind: 'error', children: text(m.notes_conflict_body) }}>
	{#snippet template(args)}
		<Alert {...args} title={m.notes_conflict_title()} />
	{/snippet}
</Story>
<Story
	name="Error with actions"
	args={{ kind: 'error', children: text(m.notes_conflict_body), actions: reload }}
>
	{#snippet template(args)}
		<Alert {...args} title={m.notes_conflict_title()} />
	{/snippet}
</Story>
<Story
	name="Long text"
	args={{ kind: 'error', children: text(m.storage_full), class: 'max-w-md' }}
/>
<Story name="Title only" args={{ children: undefined }}>
	{#snippet template(args)}
		<Alert {...args} title={m.login_sent_title()} />
	{/snippet}
</Story>
<Story name="English" globals={{ locale: 'en' }}>
	{#snippet template(args)}
		<Alert {...args} title={m.login_sent_title()} />
	{/snippet}
</Story>
