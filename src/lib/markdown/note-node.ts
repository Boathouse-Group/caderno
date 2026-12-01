import type { Data, Parent, RootContent } from 'mdast';
import type { Properties } from 'hast';

/**
 * A node of the note tree that becomes one HTML element of our choosing (`data.hName`), with
 * the properties we give it: callouts, embeds, the query box, the allowed HTML tags. The
 * markdown to HTML step renders any node it does not know as an element with these data.
 */
export interface NoteElement extends Parent {
	type: 'noteElement';
	children: RootContent[];
	data: Data & { hName: string; hProperties: Properties };
}

declare module 'mdast' {
	interface RootContentMap {
		noteElement: NoteElement;
	}
	interface BlockContentMap {
		noteElement: NoteElement;
	}
	interface PhrasingContentMap {
		noteElement: NoteElement;
	}
}

export function noteElement(
	hName: string,
	hProperties: Properties,
	children: RootContent[]
): NoteElement {
	return { type: 'noteElement', data: { hName, hProperties }, children };
}

/**
 * Puts `nodes` in the place of the child at `index`: `splice(index, 1, ...nodes)` without the
 * spread, which overflows the call stack with tens of thousands of nodes.
 */
export function replaceChild(parent: Parent, index: number, nodes: RootContent[]): void {
	const after = parent.children.splice(index);
	after.shift();
	for (const node of nodes) parent.children.push(node);
	for (const node of after) parent.children.push(node);
}

/** Elements we build that hold blocks. */
const BLOCK_ELEMENTS = new Set(['details', 'div']);

/** Whether the children of this node are blocks (paragraphs, lists) rather than words. */
export function flowParent(node: Parent): boolean {
	if (node.type === 'noteElement') {
		return BLOCK_ELEMENTS.has(String((node as NoteElement).data.hName));
	}
	return ['root', 'blockquote', 'listItem', 'footnoteDefinition'].includes(node.type);
}
