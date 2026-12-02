import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { holdForTooltip } from './hold-for-tooltip.ts';

/** Node's EventTarget, which reads a boolean `capture` when adding a listener but not when removing it. */
class Target extends EventTarget {
	override addEventListener(
		type: string,
		listener: EventListenerOrEventListenerObject | null,
		options?: AddEventListenerOptions | boolean
	) {
		super.addEventListener(
			type,
			listener,
			typeof options === 'boolean' ? { capture: options } : options
		);
	}
	override removeEventListener(
		type: string,
		listener: EventListenerOrEventListenerObject | null,
		options?: EventListenerOptions | boolean
	) {
		super.removeEventListener(
			type,
			listener,
			typeof options === 'boolean' ? { capture: options } : options
		);
	}
}

/**
 * Just enough of a document for ui-sdk's `bindHold`, with the real library: a trigger whose
 * listeners see a click only when the document's capture listeners let it through.
 */
function setup() {
	const view = Object.assign(new Target(), {
		setTimeout: (run: () => void, ms?: number) => setTimeout(run, ms),
		clearTimeout: (id: number) => clearTimeout(id)
	});
	const doc = Object.assign(new Target(), { defaultView: view, activeElement: null });
	const el = Object.assign(new Target(), {
		ownerDocument: doc,
		style: { setProperty: () => {}, removeProperty: () => {} },
		setAttribute: () => {},
		removeAttribute: () => {}
	}) as unknown as HTMLElement;
	const show = vi.fn();
	const cleanup = holdForTooltip(show)(el);
	// The trigger's own action, as Svelte's click handler runs it.
	const action = vi.fn();
	el.addEventListener('click', (event) => {
		if (!event.defaultPrevented) action();
	});

	const pointer = (type: string, pointerId: number, pointerType: string) =>
		Object.assign(new Event(type, { cancelable: true }), {
			pointerId,
			pointerType,
			isPrimary: true,
			button: 0,
			clientX: 0,
			clientY: 0
		});
	const down = (pointerId: number, pointerType = 'touch') =>
		el.dispatchEvent(pointer('pointerdown', pointerId, pointerType));
	const up = (pointerId: number, pointerType = 'touch') =>
		doc.dispatchEvent(pointer('pointerup', pointerId, pointerType));
	/** The browser's click after a release: through the document's capture, then the trigger. */
	const click = (pointerId: number, detail = 1) => {
		const atDocument = Object.assign(pointer('click', pointerId, ''), { detail });
		doc.dispatchEvent(atDocument);
		if (!atDocument.defaultPrevented)
			el.dispatchEvent(Object.assign(pointer('click', pointerId, ''), { detail }));
	};
	return { show, action, down, up, click, cleanup };
}

describe('holdForTooltip', () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it('shows the tooltip on a long press and drops its click, however late it comes', () => {
		const { show, action, down, up, click } = setup();
		down(7);
		vi.advanceTimersByTime(500);
		expect(show).toHaveBeenCalledOnce();
		up(7);
		vi.advanceTimersByTime(100);
		click(7);
		expect(action).not.toHaveBeenCalled();
	});

	it('runs the action on a short tap, without the tooltip', () => {
		const { show, action, down, up, click } = setup();
		down(7);
		vi.advanceTimersByTime(200);
		up(7);
		click(7);
		expect(show).not.toHaveBeenCalled();
		expect(action).toHaveBeenCalledOnce();
	});

	it('drops one click only, and lets the next press run even when the held one sent none', () => {
		const { action, down, up, click } = setup();
		down(3, 'pen');
		vi.advanceTimersByTime(600);
		up(3, 'pen');
		vi.advanceTimersByTime(100);
		// A pen can keep its pointer id from one press to the next.
		down(3, 'pen');
		vi.advanceTimersByTime(100);
		up(3, 'pen');
		click(3);
		expect(action).toHaveBeenCalledOnce();
	});

	it('lets a click from the keyboard or another pointer run after a long press', () => {
		const { action, down, up, click } = setup();
		down(7);
		vi.advanceTimersByTime(600);
		up(7);
		vi.advanceTimersByTime(100);
		click(-1);
		expect(action).toHaveBeenCalledOnce();
	});

	it('lets a keyboard click run after a long press, even with the pointer id of the held touch', () => {
		const { action, down, up, click } = setup();
		down(7);
		vi.advanceTimersByTime(600);
		up(7);
		vi.advanceTimersByTime(100);
		click(7, 0);
		expect(action).toHaveBeenCalledOnce();
	});

	it('forgets the held click when the next press on the trigger is one the hold ignores', () => {
		const { action, down, up, click } = setup();
		down(3, 'pen');
		vi.advanceTimersByTime(600);
		up(3, 'pen');
		vi.advanceTimersByTime(100);
		down(3, 'mouse');
		up(3, 'mouse');
		click(3);
		expect(action).toHaveBeenCalledOnce();
	});

	it('leaves a mouse alone: a long press shows nothing and clicks', () => {
		const { show, action, down, up, click } = setup();
		down(1, 'mouse');
		vi.advanceTimersByTime(800);
		up(1, 'mouse');
		click(1);
		expect(show).not.toHaveBeenCalled();
		expect(action).toHaveBeenCalledOnce();
	});

	it('stops listening when the trigger goes', () => {
		const { show, action, down, up, click, cleanup } = setup();
		cleanup?.();
		down(7);
		vi.advanceTimersByTime(600);
		up(7);
		click(7);
		expect(show).not.toHaveBeenCalled();
		expect(action).toHaveBeenCalledOnce();
	});
});
