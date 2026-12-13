<script module lang="ts">
	import { expect, fn, screen, waitFor, within } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import type { TreeOrder } from '#lib/notes/order.ts';
	import { m } from '#lib/paraglide/messages.js';
	import SortMenu from './SortMenu.svelte';

	const { Story } = preview.meta({
		component: SortMenu,
		args: { order: 'name', folderPosition: 'first' }
	});

	const choice = (name: string) => screen.getByRole('menuitemradio', { name });

	/** The labels of the choices in a group, with the one that is checked. */
	function group(name: string) {
		const items = within(screen.getByRole('group', { name })).getAllByRole('menuitemradio');
		return {
			labels: items.map((item) => item.textContent?.trim()),
			checked: items
				.filter((item) => item.getAttribute('aria-checked') === 'true')
				.map((item) => item.textContent?.trim())
		};
	}

	/** Opens the menu and finds the choices in use. */
	async function expectInUse(button: HTMLElement, order: string, position: string) {
		button.click();
		await waitFor(() => expect(screen.getByRole('menu', { name: m.notes_sort() })).toBeVisible());
		await expect(group(m.notes_sort()).checked).toEqual([order]);
		await expect(group(m.notes_folder_position()).checked).toEqual([position]);
	}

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

<!-- At the end of the search's row, as narrow as the sidebar gets. -->
{#snippet row(args: TreeOrder)}
	<div class="flex h-80 w-64 items-start justify-end rounded-card border border-line p-3">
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
	play={async ({ canvas }) => {
		await expectInUse(
			canvas.getByRole('button', { name: m.notes_sort() }),
			m.notes_sort_name(),
			m.notes_folder_position_first()
		);
		await expect(group(m.notes_sort()).labels).toEqual([
			m.notes_sort_name(),
			m.notes_sort_changed(),
			m.notes_sort_created()
		]);
		await expect(group(m.notes_folder_position()).labels).toEqual([
			m.notes_folder_position_first(),
			m.notes_folder_position_last(),
			m.notes_folder_position_mixed()
		]);
		// A line that shows between the two.
		const line = screen.getByRole('separator').getBoundingClientRect();
		await expect(line.height).toBe(1);
		await expect(line.top).toBeGreaterThan(
			choice(m.notes_sort_created()).getBoundingClientRect().bottom
		);
		await expect(line.bottom).toBeLessThan(
			choice(m.notes_folder_position_first()).getBoundingClientRect().top
		);
	}}
/>
<Story
	name="By last change"
	args={{ order: 'changed' }}
	template={row}
	play={async ({ canvas }) => {
		await expectInUse(
			canvas.getByRole('button', { name: m.notes_sort() }),
			m.notes_sort_changed(),
			m.notes_folder_position_first()
		);
	}}
/>
<Story
	name="By creation date"
	args={{ order: 'created' }}
	template={row}
	play={async ({ canvas }) => {
		await expectInUse(
			canvas.getByRole('button', { name: m.notes_sort() }),
			m.notes_sort_created(),
			m.notes_folder_position_first()
		);
	}}
/>
<Story
	name="Folders last"
	args={{ folderPosition: 'last' }}
	template={row}
	play={async ({ canvas }) => {
		await expectInUse(
			canvas.getByRole('button', { name: m.notes_sort() }),
			m.notes_sort_name(),
			m.notes_folder_position_last()
		);
	}}
/>
<Story
	name="Folders mixed with notes"
	args={{ order: 'changed', folderPosition: 'mixed' }}
	template={row}
	play={async ({ canvas }) => {
		await expectInUse(
			canvas.getByRole('button', { name: m.notes_sort() }),
			m.notes_sort_changed(),
			m.notes_folder_position_mixed()
		);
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
		// The arrows go from one group to the other, across the line.
		await userEvent.keyboard('{Home}');
		await waitFor(() => expect(choice(m.notes_sort_name())).toHaveFocus());
		await userEvent.keyboard('{ArrowDown}');
		await waitFor(() => expect(choice(m.notes_sort_changed())).toHaveFocus());
		await userEvent.keyboard('{ArrowDown}{ArrowDown}');
		await waitFor(() => expect(choice(m.notes_folder_position_first())).toHaveFocus());
		await userEvent.keyboard('{ArrowUp}');
		await waitFor(() => expect(choice(m.notes_sort_created())).toHaveFocus());
		await userEvent.keyboard('{Enter}');
		await expect(posted).toHaveBeenLastCalledWith({ order: 'created' });
		await waitFor(() => expect(button).toHaveFocus());

		await userEvent.keyboard('{Enter}');
		await waitFor(() => expect(screen.getByRole('menu')).toBeVisible());
		await userEvent.keyboard('{End}');
		await waitFor(() => expect(choice(m.notes_folder_position_mixed())).toHaveFocus());
		await userEvent.keyboard('{Enter}');
		await waitFor(() => expect(posted).toHaveBeenCalledTimes(2));
		await expect(posted).toHaveBeenLastCalledWith({ folderPosition: 'mixed' });
		await waitFor(() => expect(button).toHaveFocus());

		// Nothing was saved here, so the marks are still on the order of the list. Choosing one of
		// those posts it too, and Escape closes the menu.
		await userEvent.keyboard('{Enter}');
		await waitFor(() => expect(choice(m.notes_folder_position_first())).toBeVisible());
		await expect(choice(m.notes_folder_position_first())).toHaveAttribute('aria-checked', 'true');
		await userEvent.click(choice(m.notes_folder_position_first()));
		await waitFor(() => expect(posted).toHaveBeenCalledTimes(3));
		await expect(posted).toHaveBeenLastCalledWith({ folderPosition: 'first' });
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
	play={async ({ canvas }) => {
		await expectInUse(canvas.getByRole('button', { name: 'Sort notes' }), 'Name', 'Folders first');
		await expect(group('Sort notes').labels).toEqual(['Name', 'Last change', 'Creation date']);
		await expect(group('Folder position').labels).toEqual([
			'Folders first',
			'Folders last',
			'Folders mixed with notes'
		]);
	}}
/>
