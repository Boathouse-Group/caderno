// Lints the LLM Wiki under wiki/ (see AGENTS.md). Runs with `node scripts/wiki-lint.ts`.
// Only erasable TypeScript syntax and node: built-ins, so Node's type stripping can run it.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FEATURE_KEYS = ['status', 'phase', 'updated'];
const DECISION_KEYS = ['date', 'origin', 'status'];
const FEATURE_STATUS = ['planned', 'in-progress', 'done'];
const FEATURE_PHASE = ['v1', 'phase-2', 'phase-3'];
const DECISION_STATUS = ['accepted', 'superseded'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LOG_HEADING_RE = /^## \[(\d{4}-\d{2}-\d{2})\] [a-z][a-z-]* \| \S.*$/;
const LINK_RE = /\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;

function toPosix(p: string): string {
	return p.split(path.sep).join('/');
}

function listMarkdown(dir: string): string[] {
	if (!existsSync(dir)) return [];
	const found: string[] = [];
	for (const entry of readdirSync(dir)) {
		const full = path.join(dir, entry);
		if (statSync(full).isDirectory()) found.push(...listMarkdown(full));
		else if (entry.endsWith('.md')) found.push(full);
	}
	return found.sort();
}

function stripCode(markdown: string): string {
	return markdown.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
}

function parseFrontMatter(markdown: string): Record<string, string> | null {
	const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(markdown);
	if (!match) return null;
	const data: Record<string, string> = {};
	for (const line of match[1].split(/\r?\n/)) {
		const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
		if (kv) data[kv[1]] = kv[2].trim();
	}
	return data;
}

interface LocalLink {
	target: string;
	resolved: string;
}

// Relative links only; external URLs, mailto: and pure anchors are skipped.
function localLinks(file: string, markdown: string): LocalLink[] {
	const links: LocalLink[] = [];
	for (const match of stripCode(markdown).matchAll(LINK_RE)) {
		const raw = match[1];
		if (raw.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(raw)) continue;
		const target = decodeURI(raw.split('#')[0]);
		if (target === '') continue;
		links.push({ target, resolved: path.resolve(path.dirname(file), target) });
	}
	return links;
}

export function lintWiki(rootDir: string): string[] {
	const problems: string[] = [];
	const root = path.resolve(rootDir);
	const wikiDir = path.join(root, 'wiki');
	const rel = (file: string): string => toPosix(path.relative(root, file));

	const indexFile = path.join(wikiDir, 'index.md');
	const logFile = path.join(wikiDir, 'log.md');
	const pages = listMarkdown(wikiDir);
	if (!existsSync(indexFile)) problems.push('wiki/index.md is missing');
	if (!existsSync(logFile)) problems.push('wiki/log.md is missing');

	const contents = new Map<string, string>();
	for (const file of pages) contents.set(file, readFileSync(file, 'utf8'));
	const rootDocs = ['AGENTS.md', 'README.md']
		.map((name) => path.join(root, name))
		.filter((file) => existsSync(file));
	for (const file of rootDocs) contents.set(file, readFileSync(file, 'utf8'));

	// Broken relative links in the wiki and in the root docs.
	const inbound = new Map<string, Set<string>>();
	for (const [file, markdown] of contents) {
		for (const link of localLinks(file, markdown)) {
			if (!existsSync(link.resolved)) {
				problems.push(`${rel(file)}: broken link to ${link.target}`);
				continue;
			}
			if (!inbound.has(link.resolved)) inbound.set(link.resolved, new Set());
			inbound.get(link.resolved)?.add(file);
		}
	}

	// Pages missing from the index.
	const indexed = new Set<string>();
	if (existsSync(indexFile)) {
		for (const link of localLinks(indexFile, contents.get(indexFile) ?? '')) {
			indexed.add(link.resolved);
		}
	}
	for (const file of pages) {
		if (file === indexFile) continue;
		if (!indexed.has(file)) problems.push(`${rel(file)}: not listed in wiki/index.md`);
	}

	// Orphans: no link from any other wiki page besides the index.
	for (const file of pages) {
		if (file === indexFile || file === logFile) continue;
		const sources = [...(inbound.get(file) ?? [])].filter(
			(source) => source !== file && source !== indexFile && pages.includes(source)
		);
		if (sources.length === 0) problems.push(`${rel(file)}: orphan page (no inbound link)`);
	}

	// Front matter of feature and decision pages.
	for (const file of pages) {
		const folder = toPosix(path.relative(wikiDir, path.dirname(file)));
		const isFeature = folder === 'features';
		const isDecision = folder === 'decisions';
		if (!isFeature && !isDecision) continue;
		const data = parseFrontMatter(contents.get(file) ?? '');
		if (!data) {
			problems.push(`${rel(file)}: missing front matter`);
			continue;
		}
		for (const key of isFeature ? FEATURE_KEYS : DECISION_KEYS) {
			if (!data[key]) problems.push(`${rel(file)}: front matter is missing "${key}"`);
		}
		for (const key of ['updated', 'date']) {
			if (data[key] && !DATE_RE.test(data[key])) {
				problems.push(`${rel(file)}: "${key}" must be YYYY-MM-DD`);
			}
		}
		if (isFeature) {
			if (data.status && !FEATURE_STATUS.includes(data.status)) {
				problems.push(`${rel(file)}: status must be one of ${FEATURE_STATUS.join(', ')}`);
			}
			if (data.phase && !FEATURE_PHASE.includes(data.phase)) {
				problems.push(`${rel(file)}: phase must be one of ${FEATURE_PHASE.join(', ')}`);
			}
		} else if (data.status && !DECISION_STATUS.includes(data.status)) {
			problems.push(`${rel(file)}: status must be one of ${DECISION_STATUS.join(', ')}`);
		}
	}

	// The log is append-only, newest at the bottom.
	if (existsSync(logFile)) {
		let previous = '';
		for (const line of (contents.get(logFile) ?? '').split(/\r?\n/)) {
			if (!line.startsWith('## ')) continue;
			const match = LOG_HEADING_RE.exec(line);
			if (!match) {
				problems.push(
					`wiki/log.md: heading does not match "## [YYYY-MM-DD] kind | title": ${line}`
				);
				continue;
			}
			if (match[1] < previous) problems.push(`wiki/log.md: entry out of order: ${line}`);
			previous = match[1];
		}
	}

	// Nothing commercial: no currency symbols in the wiki.
	for (const [file, markdown] of contents) {
		if (/[€£]/.test(markdown)) problems.push(`${rel(file)}: contains a currency symbol`);
	}

	return problems;
}

function main(): void {
	const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
	const problems = lintWiki(root);
	if (problems.length > 0) {
		console.error(problems.join('\n'));
		console.error(`\nwiki lint: ${problems.length} problem(s)`);
		process.exit(1);
	}
	console.log('wiki lint: OK');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main();
}
