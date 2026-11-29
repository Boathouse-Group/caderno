<script module lang="ts">
	import { expect } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import FavouriteStar from './FavouriteStar.svelte';

	const { Story } = preview.meta({
		component: FavouriteStar,
		args: { path: 'Projetos/Restaurante/Orçamento.md', favourite: false }
	});
</script>

<Story
	name="Off"
	play={async ({ canvas }) => {
		await expect(canvas.getByRole('button')).toHaveAttribute('aria-pressed', 'false');
	}}
/>
<Story
	name="On"
	args={{ favourite: true }}
	play={async ({ canvas }) => {
		await expect(canvas.getByRole('button')).toHaveAttribute('aria-pressed', 'true');
	}}
/>
<Story
	name="Long text"
	args={{ path: 'Projetos/Notas de uma reunião muito longa sobre o orçamento do próximo ano.md' }}
/>
<Story name="English" globals={{ locale: 'en' }} />
