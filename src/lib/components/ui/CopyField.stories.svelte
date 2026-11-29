<script module lang="ts">
	import preview from '#storybook/preview.ts';
	import { m } from '#lib/paraglide/messages.js';
	import CopyField from './CopyField.svelte';

	const { Story } = preview.meta({
		component: CopyField,
		// The label comes from the messages in each template, at render time, so it follows the
		// language.
		args: { value: 'https://caderno.io/mcp', label: '', class: 'max-w-field-long' }
	});
</script>

<Story name="Link">
	{#snippet template(args)}
		<CopyField {...args} label={m.notes_connector_label()} />
	{/snippet}
</Story>
<Story name="Multiline" args={{ multiline: true }}>
	{#snippet template(args)}
		<CopyField {...args} value={m.onboarding_ask_sentence()} label={m.onboarding_ask_label()} />
	{/snippet}
</Story>
<Story name="Long text" args={{ multiline: true }}>
	{#snippet template(args)}
		<CopyField
			{...args}
			value={[m.notes_conflict_body(), m.storage_full(), m.notes_conflict_body()].join('\n\n')}
			label={m.onboarding_ask_label()}
		/>
	{/snippet}
</Story>
<Story name="English" globals={{ locale: 'en' }}>
	{#snippet template(args)}
		<CopyField {...args} label={m.notes_connector_label()} />
	{/snippet}
</Story>
