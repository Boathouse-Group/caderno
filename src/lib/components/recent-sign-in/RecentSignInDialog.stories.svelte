<script module lang="ts">
	import { expect, screen, waitFor } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { RecentSignIn } from './recent-sign-in.svelte';
	import RecentSignInDialog from './RecentSignInDialog.svelte';

	/** A sign-in that is not recent, with its window open, as an action that needs it opens it. */
	function waiting(): RecentSignIn {
		const recent = new RecentSignIn(0, 10);
		void recent.confirm();
		return recent;
	}

	const { Story } = preview.meta({
		component: RecentSignInDialog,
		args: { recent: waiting(), email: 'ana@example.test', hasPasskey: true },
		// The dialog is drawn in the top layer, outside the story's root.
		parameters: { a11y: { context: 'body' } }
	});
</script>

{#snippet open(args: { email: string; hasPasskey: boolean; description?: string })}
	<RecentSignInDialog {...args} recent={waiting()} />
{/snippet}

<Story
	name="Open"
	template={open}
	play={async () => {
		await expect(
			await screen.findByRole('dialog', { name: m.instance_reauth_title() })
		).toBeVisible();
	}}
/>
<Story name="Code only" args={{ hasPasskey: false }} template={open} />
<Story name="Another action">
	{#snippet template(args)}
		<RecentSignInDialog
			{...args}
			recent={waiting()}
			description={m.connect_reauth_body({ minutes: 10 })}
		/>
	{/snippet}
</Story>
<Story
	name="Closes with Escape"
	template={open}
	play={async ({ userEvent }) => {
		await screen.findByRole('dialog');
		await userEvent.keyboard('{Escape}');
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
	}}
/>
<Story name="English" template={open} globals={{ locale: 'en' }} />
