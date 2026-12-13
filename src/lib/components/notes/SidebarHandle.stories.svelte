<script module lang="ts">
	import { expect, fn } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { SIDEBAR_WIDTH, sidebarWidthRem } from '#lib/notes/sidebar.ts';
	import SidebarHandle from './SidebarHandle.svelte';

	const { Story } = preview.meta({
		component: SidebarHandle,
		args: { width: SIDEBAR_WIDTH.default, controls: 'panel', onsettle: fn() }
	});
</script>

<!-- Beside a panel, as in the notebook view, where it shows from 1024 px. -->
{#snippet beside(args: { width: number; controls: string; onsettle?: (width: number) => void })}
	<div
		id="panel"
		class="relative h-80 rounded-card border border-line"
		style:width={sidebarWidthRem(args.width)}
	>
		<SidebarHandle {...args} />
	</div>
{/snippet}

<Story
	name="Default"
	template={beside}
	play={async ({ canvas, canvasElement }) => {
		const handle = canvas.getByRole('separator', { name: m.notes_sidebar_width() });
		await expect(handle).toHaveAttribute('aria-orientation', 'vertical');
		await expect(handle).toHaveAttribute('aria-controls', 'panel');
		await expect(handle).toHaveAttribute('aria-valuenow', '288');
		await expect(handle).toHaveAttribute('aria-valuemin', '256');
		await expect(handle).toHaveAttribute('aria-valuemax', '448');
		await expect(handle).toHaveAttribute(
			'aria-valuetext',
			m.notes_sidebar_width_value({ px: 288 })
		);
		// In the gap beside the panel, over none of it, and wide enough to grab.
		const panel = canvasElement.querySelector('#panel')!.getBoundingClientRect();
		const box = handle.getBoundingClientRect();
		await expect(box.left).toBeGreaterThanOrEqual(panel.right - 1);
		await expect(box.width).toBeGreaterThanOrEqual(24);
	}}
/>
<Story
	name="Keyboard"
	template={beside}
	play={async ({ canvas, userEvent, args }) => {
		const handle = canvas.getByRole('separator');
		const now = () => Number(handle.getAttribute('aria-valuenow'));
		await userEvent.tab();
		await expect(handle).toHaveFocus();
		await expect(getComputedStyle(handle).outlineStyle).toBe('solid');

		await userEvent.keyboard('{ArrowRight}');
		await expect(now()).toBe(304);
		await userEvent.keyboard('{ArrowLeft}{ArrowLeft}');
		await expect(now()).toBe(272);
		await expect(args.onsettle).toHaveBeenLastCalledWith(272);
		await userEvent.keyboard('{End}{ArrowRight}');
		await expect(now()).toBe(448);
		await userEvent.keyboard('{Home}{ArrowLeft}');
		await expect(now()).toBe(256);
		// A key that changes nothing keeps nothing.
		await expect(args.onsettle).toHaveBeenCalledTimes(5);
		// With Alt, the key is the browser's.
		await userEvent.keyboard('{Alt>}{ArrowRight}{/Alt}');
		await expect(now()).toBe(256);
	}}
/>
<Story name="Widest" args={{ width: SIDEBAR_WIDTH.max }} template={beside} />
<Story name="English" template={beside} globals={{ locale: 'en' }} />
