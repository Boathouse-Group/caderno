<script module lang="ts">
	import { expect, fn, screen, waitFor } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import type { NoteOrder } from '#lib/notes/order.ts';
	import { m } from '#lib/paraglide/messages.js';
	import SortMenu from './SortMenu.svelte';

	const { Story } = preview.meta({
		component: SortMenu,
		args: { order: 'name' }
	});

	const choice = (name: string) => screen.getByRole('menuitemradio', { name });

	/** What the menu's form posts, kept from leaving the page. */
	const posted = fn();
	function catchPosts() {
		posted.mockClear();
		const onSubmit = (event: SubmitEvent) => {
			event.preventDefault();
			posted(Object.fromEntries(new FormData(event.target as HTMLFormElement)));
		};
		document.addEventListener('submit', onSubmit, true);
		return () => document.removeEventListener('submit', onSubmit, true);
	}
</script>

<!-- At the end of the sidebar's first row, as narrow as the sidebar gets. -->
{#snippet row(args: { order: NoteOrder })}
	<div class="flex h-72 w-64 items-start justify-end rounded-card border border-line p-3">
		<SortMenu {...args} />
	</div>
{/snippet}

<Story
	name="Default"
	template={row}
	play={async ({ canvas }) => {
		const button = canvas.getByRole('button', { name: m.notes_sort() });
		await expect(button).toHaveAttribute('aria-haspopup', 'menu');
		await expect(button).toHaveAttribute('aria-expanded', 'false');
		await expect(screen.queryByRole('menu')).toBeNull();
	}}
/>
<!-- The accessibility check runs with the menu open. -->
<Story
	name="Open"
	template={row}
	play={async ({ canvas, userEvent }) => {
		await userEvent.click(canvas.getByRole('button', { name: m.notes_sort() }));
		await waitFor(() => expect(screen.getByRole('menu', { name: m.notes_sort() })).toBeVisible());
		await expect(choice(m.notes_sort_name())).toHaveAttribute('aria-checked', 'true');
		await expect(choice(m.notes_sort_changed())).toHaveAttribute('aria-checked', 'false');
	}}
/>
<Story
	name="By last change"
	args={{ order: 'changed' }}
	template={row}
	play={async ({ canvas, userEvent }) => {
		await userEvent.click(canvas.getByRole('button', { name: m.notes_sort() }));
		await waitFor(() => expect(choice(m.notes_sort_changed())).toBeVisible());
		await expect(choice(m.notes_sort_changed())).toHaveAttribute('aria-checked', 'true');
		await expect(choice(m.notes_sort_name())).toHaveAttribute('aria-checked', 'false');
	}}
/>
<Story
	name="Keyboard"
	template={row}
	beforeEach={catchPosts}
	play={async ({ canvas, userEvent }) => {
		const button = canvas.getByRole('button', { name: m.notes_sort() });
		await userEvent.tab();
		await expect(button).toHaveFocus();
		await userEvent.keyboard('{Enter}');
		await waitFor(() => expect(screen.getByRole('menu')).toBeVisible());
		await userEvent.keyboard('{End}');
		await waitFor(() => expect(choice(m.notes_sort_changed())).toHaveFocus());
		await userEvent.keyboard('{Enter}');
		await expect(posted).toHaveBeenCalledWith({ order: 'changed' });
		await waitFor(() => expect(button).toHaveFocus());

		// Nothing was saved here, so the mark is still on the order of the list. Choosing that order
		// posts it too, and Escape closes the menu.
		await userEvent.keyboard('{Enter}');
		await waitFor(() => expect(choice(m.notes_sort_name())).toBeVisible());
		await expect(choice(m.notes_sort_name())).toHaveAttribute('aria-checked', 'true');
		await userEvent.click(choice(m.notes_sort_name()));
		await waitFor(() => expect(posted).toHaveBeenCalledTimes(2));
		await expect(posted).toHaveBeenLastCalledWith({ order: 'name' });
		await waitFor(() => expect(button).toHaveFocus());
		await userEvent.keyboard('{Enter}');
		await waitFor(() => expect(screen.getByRole('menu')).toBeVisible());
		await userEvent.keyboard('{Escape}');
		await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
		await expect(button).toHaveFocus();
	}}
/>
<Story
	name="English"
	template={row}
	globals={{ locale: 'en' }}
	play={async ({ canvas, userEvent }) => {
		await userEvent.click(canvas.getByRole('button', { name: 'Sort notes' }));
		await waitFor(() => expect(choice('By last change, newest first')).toBeVisible());
		await expect(choice('By name, A to Z')).toBeVisible();
	}}
/>
