import { bindHold } from '@ui-sdk/core';
import type { Attachment } from 'svelte/attachments';

/**
 * Touch screens have no hover: on a tooltip's trigger, a long press with a finger or a pen calls
 * `show` and does not press the trigger, and a short tap presses it. A mouse and the keyboard
 * are left alone.
 *
 * The browser can still send the click of a held touch after the release (Chrome does when the
 * touch is shorter than its own long press), and that click can come after ui-sdk's guard has
 * stopped waiting for it. So the click of the pointer that held is dropped here whenever it
 * comes, once; the next press on the trigger forgets it.
 */
export function holdForTooltip(show: () => void): Attachment<HTMLElement> {
	return (el) => {
		let pressing: number | undefined;
		let held: number | undefined;
		const unbind = bindHold(el, {
			keys: [],
			onPress: ({ event, input }) => {
				if (input !== 'touch' && input !== 'pen') return false;
				pressing = (event as PointerEvent).pointerId;
			},
			onHold: () => show(),
			onEnd: (end) => {
				held = end.held ? pressing : undefined;
			}
		});
		const forget = () => {
			held = undefined;
		};
		const drop = (event: Event) => {
			// A click from the keyboard or a screen reader (detail 0) always runs.
			if ((event as MouseEvent).detail === 0) return;
			if (held === undefined || (event as PointerEvent).pointerId !== held) return;
			held = undefined;
			event.preventDefault();
			event.stopImmediatePropagation();
		};
		el.addEventListener('pointerdown', forget, true);
		el.addEventListener('click', drop, true);
		return () => {
			unbind();
			el.removeEventListener('pointerdown', forget, true);
			el.removeEventListener('click', drop, true);
		};
	};
}
