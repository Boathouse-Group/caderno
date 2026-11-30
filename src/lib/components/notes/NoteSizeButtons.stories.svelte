<script module lang="ts">
	import { expect, userEvent } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import NoteSizeButtons from './NoteSizeButtons.svelte';

	const { Story } = preview.meta({
		component: NoteSizeButtons,
		args: { size: 15 }
	});
</script>

<Story
	name="Default"
	play={async ({ canvas }) => {
		await expect(canvas.getByRole('group', { name: 'Tamanho do texto' })).toBeVisible();
		await expect(canvas.getByRole('button', { name: 'Tamanho normal do texto' })).toHaveAttribute(
			'aria-disabled',
			'true'
		);
		await expect(canvas.getByRole('status')).toHaveTextContent('Texto a 100%');
	}}
/>
<Story
	name="Bigger"
	play={async ({ canvas }) => {
		await userEvent.click(canvas.getByRole('button', { name: 'Texto maior' }));
		await expect(canvas.getByRole('status')).toHaveTextContent('Texto a 113%');
	}}
/>
<Story
	name="Largest"
	args={{ size: 19 }}
	play={async ({ canvas }) => {
		await expect(canvas.getByRole('button', { name: 'Texto maior' })).toHaveAttribute(
			'aria-disabled',
			'true'
		);
	}}
/>
<Story name="Smallest" args={{ size: 13 }} />
<Story name="English" globals={{ locale: 'en' }} />
