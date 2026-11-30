<script module lang="ts">
	import { formAction } from '@storybook/sveltekit/forms.mock';
	import { expect, screen } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import { m } from '#lib/paraglide/messages.js';
	import BuiltInCopy from './BuiltInCopy.svelte';

	const { Story } = preview.meta({
		component: BuiltInCopy,
		args: { name: 'note-conventions', newerDefault: false, canChange: true }
	});
</script>

<Story name="Your copy" />
<Story name="Newer default" args={{ newerDefault: true }} />
<Story name="Read only" args={{ canChange: false }} />
<Story
	name="Asks before going back"
	beforeEach={() => {
		formAction.mockImplementation(() => new Promise(() => {}));
	}}
	play={async ({ canvas, userEvent }) => {
		await userEvent.click(canvas.getByRole('button', { name: m.skills_base_reset() }));
		await expect(await screen.findByTestId('confirm-dialog')).toHaveTextContent(
			m.skills_base_reset_confirm_body()
		);
	}}
/>
<Story name="English" args={{ newerDefault: true }} globals={{ locale: 'en' }} />
