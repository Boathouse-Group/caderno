<script module lang="ts">
	import { page } from '$app/state';
	import { expect } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import LocaleSwitch from './LocaleSwitch.svelte';

	const { Story } = preview.meta({
		component: LocaleSwitch,
		// The list opens upwards, as at the bottom of a page.
		parameters: { layout: 'centered' },
		beforeEach: () => {
			page.url = new URL('/precos?plano=equipa', location.origin);
		}
	});
</script>

<Story name="Closed" />
<Story
	name="Open"
	play={async ({ canvasElement, canvas, userEvent }) => {
		const details = canvasElement.querySelector('details');
		await userEvent.click(canvas.getByTestId('locale-switch-button'));
		await expect(details).toHaveAttribute('open');
		const english = canvas.getByRole('link', { name: 'English' });
		// Each language comes back to the same page and query.
		await expect(english.getAttribute('href')).toContain(
			encodeURIComponent('/precos?plano=equipa')
		);
		await expect(canvas.getByRole('link', { name: 'Português' })).toHaveAttribute(
			'aria-current',
			'true'
		);
		await userEvent.keyboard('{Escape}');
		await expect(details).not.toHaveAttribute('open');
	}}
/>
<Story name="English" globals={{ locale: 'en' }} />
