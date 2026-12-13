import type { Attachment } from 'svelte/attachments';

/**
 * Shows a name inside this element that `truncate` cuts in full on hover, as the browser's own
 * tooltip. The `title` is set when the pointer reaches a name that is cut at that moment, so the
 * page's HTML holds none. Screen readers read the whole text of a cut name without it. The name
 * is the first text of its element; what follows it there is for screen readers only.
 */
export const fullNames: Attachment<HTMLElement> = (root) => {
	const onOver = (event: Event) => {
		const name = (event.target as Element).closest<HTMLElement>('.truncate');
		if (!name) return;
		if (name.scrollWidth > name.clientWidth) name.title = name.firstChild?.textContent ?? '';
		else name.removeAttribute('title');
	};
	root.addEventListener('pointerover', onOver);
	return () => root.removeEventListener('pointerover', onOver);
};
