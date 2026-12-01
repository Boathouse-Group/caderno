import { CONTINUE, EXIT, SKIP, type visit as Visit } from 'unist-util-visit';

export { SKIP };

interface Node {
	type: string;
	children?: Node[];
}

type Visitor = (node: Node, index: number | undefined, parent: Node | undefined) => unknown;
type Result = readonly unknown[];

const NOTHING: Result = [];

function toResult(value: unknown): Result {
	if (Array.isArray(value)) return value;
	if (typeof value === 'number') return [CONTINUE, value];
	return value === null || value === undefined ? NOTHING : [value];
}

function walk(tree: Node, test: unknown, visitor: unknown, reverse?: unknown): void {
	if (reverse !== undefined) throw new Error('visit: a reverse walk is not supported');
	let type: string | null = null;
	let enter: Visitor;
	if (typeof visitor === 'function') {
		if (typeof test !== 'string' && test !== null && test !== undefined) {
			throw new Error('visit: only a node type is supported as a test');
		}
		type = test ?? null;
		enter = visitor as Visitor;
	} else if (typeof test === 'function' && visitor === undefined) {
		enter = test as Visitor;
	} else {
		throw new Error('visit: expected a visitor');
	}

	const one = (node: Node, index: number | undefined, parent: Node | undefined): Result => {
		let result = NOTHING;
		if (type === null || node.type === type) {
			result = toResult(enter(node, index, parent));
			if (result[0] === EXIT) return result;
		}
		if (node.children && result[0] !== SKIP) {
			let offset = 0;
			while (offset > -1 && offset < node.children.length) {
				const sub = one(node.children[offset], offset, node);
				if (sub[0] === EXIT) return sub;
				offset = typeof sub[1] === 'number' ? sub[1] : offset + 1;
			}
		}
		return result;
	};
	one(tree, undefined, undefined);
}

/**
 * `visit` of unist-util-visit, for the renderer's walks: preorder, an optional test by node
 * type, and the same answers from the visitor (`SKIP`, `EXIT`, an index to go on from). It
 * reads each parent's children after the visitor, as the library does, so a visitor can
 * replace them. The library names a function for every node it visits, for its stack traces,
 * which costs several milliseconds per walk of a large note. It keeps the library's type for
 * the callers' node types, and throws on a test other than a node type and on a reverse walk.
 */
export const visit = walk as unknown as typeof Visit;
