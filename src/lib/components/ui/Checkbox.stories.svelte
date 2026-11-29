<script module lang="ts">
	import { expect } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Checkbox from './Checkbox.svelte';

	const { Story } = preview.meta({
		component: Checkbox,
		args: { name: 'folderIds', label: 'Projetos/Cozinha', class: 'max-w-md' }
	});
</script>

<Story
	name="Unchecked"
	play={async ({ canvas, userEvent }) => {
		const box = canvas.getByRole('checkbox', { name: 'Projetos/Cozinha' });
		await expect(box).not.toBeChecked();
		// The label covers the whole row.
		await userEvent.click(canvas.getByText('Projetos/Cozinha'));
		await expect(box).toBeChecked();
	}}
/>
<Story name="Checked" args={{ checked: true }} />
<Story name="Disabled" args={{ disabled: true }} />
<Story name="With a description">
	{#snippet template(args)}
		<Checkbox
			{...args}
			label={m.connect_access_write()}
			description={m.connect_access_write_hint()}
		/>
	{/snippet}
</Story>
<Story name="With an aside">
	{#snippet template(args)}
		<Checkbox {...args}>
			{#snippet aside()}
				<span class="text-base text-ink-muted">{m.connect_folder_notes({ count: 12 })}</span>
			{/snippet}
		</Checkbox>
	{/snippet}
</Story>
<Story
	name="Long text"
	args={{
		label:
			'Projetos/Restaurante/Fornecedores e contactos de quem nos entrega o peixe às terças e sextas'
	}}
/>
<Story name="English" globals={{ locale: 'en' }}>
	{#snippet template(args)}
		<Checkbox
			{...args}
			label={m.connect_access_write()}
			description={m.connect_access_write_hint()}
		/>
	{/snippet}
</Story>
