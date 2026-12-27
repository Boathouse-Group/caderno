import { m } from '#lib/paraglide/messages.js';

let hints = 0;

function markHint(block: HTMLElement, wide: boolean, kind: 'diagram' | 'table', text: string) {
	let hint = block.nextElementSibling;
	if (!hint?.classList.contains(`${kind}-hint`)) {
		if (!wide) return;
		hint = document.createElement('p');
		hint.className = `${kind}-hint`;
		hint.id = `${kind}-hint-${++hints}`;
		hint.textContent = text;
		block.after(hint);
	}
	hint.toggleAttribute('hidden', !wide);
	block.toggleAttribute('data-wide', wide);
	if (wide) block.setAttribute('aria-describedby', hint.id);
	else block.removeAttribute('aria-describedby');
}

/**
 * A code block, table or diagram wider than the page scrolls sideways; a keyboard reaches it too.
 * A wide diagram or table also gets a visible line below it that says it scrolls. The container
 * is watched until `stop`; `mark` is for a block that came in after the last look.
 */
export function watchWideBlocks(container: HTMLElement): { mark: () => void; stop: () => void } {
	function mark() {
		const blocks = container.querySelectorAll<HTMLElement>('pre, .table-scroll, .mermaid-diagram');
		for (const block of blocks) {
			// The box can change width on its own (the notebook's sidebar), so it is watched too.
			observer.observe(block);
			const wide = block.scrollWidth > block.clientWidth;
			if (wide) block.tabIndex = 0;
			else block.removeAttribute('tabindex');
			if (block.classList.contains('mermaid-diagram')) {
				markHint(block, wide, 'diagram', m.notes_diagram_wide());
			} else if (block.classList.contains('table-scroll')) {
				markHint(block, wide, 'table', m.notes_table_wide());
			}
		}
	}
	// A hint that appears or hides changes the note's height. Inside the observer's callback that
	// starts a second resize in the same frame, which the browser reports as a loop error, so the
	// page changes in the next frame.
	let frame = 0;
	const observer = new ResizeObserver(() => {
		cancelAnimationFrame(frame);
		frame = requestAnimationFrame(mark);
	});
	observer.observe(container);
	mark();
	return {
		mark,
		stop: () => {
			cancelAnimationFrame(frame);
			observer.disconnect();
		}
	};
}
