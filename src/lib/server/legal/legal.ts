import { SUPPORT_EMAIL } from '$app/env/private';
import { analyzeNote } from '#lib/markdown/extract.ts';
import { renderNote } from '#lib/markdown/render.ts';
import { rendererWords } from '#lib/markdown/words.ts';
import { plansEnabled } from '#lib/server/plans/plans.ts';

const files = import.meta.glob<string>('../../content/*/*/*.md', {
	query: '?raw',
	import: 'default',
	eager: true
});

export type LegalDocument = 'legal/privacy' | 'legal/terms' | 'docs/connector';

/** What a content page may show or hide: a string is shown where `{{name}}` stands, and any value turns `{{#if name}}` on. */
export type ContentValues = Record<string, string | boolean | undefined>;

/**
 * Fills a content page. A line `{{#if name}}` opens a block that stays only when the value is set
 * (`{{#if a|b}}`: when either is), blocks nest, a line `{{/if}}` closes it, and `{{name}}`
 * becomes the value.
 */
export function fillContent(content: string, values: ContentValues): string {
	const out: string[] = [];
	const open: boolean[] = [];
	for (const line of content.split('\n')) {
		const start = line.match(/^\{\{#if (\w+(?:\|\w+)*)\}\}$/);
		if (start) {
			open.push(start[1].split('|').some((name) => Boolean(values[name])));
		} else if (line === '{{/if}}') {
			if (open.pop() === undefined) throw new Error('Content page: {{/if}} without {{#if}}');
		} else if (open.every(Boolean)) {
			out.push(line.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(values[name] ?? '')));
		}
	}
	if (open.length) throw new Error('Content page: {{#if}} without {{/if}}');
	return out.join('\n');
}

/**
 * Whether this install serves the privacy policy and the terms: only the hosted service, which
 * has plans. They are the company's texts for its own service, and say nothing about a
 * self-hosted install, whose admin answers for its data.
 */
export function legalPagesEnabled(): boolean {
	return plansEnabled();
}

/** The values the pages are filled with on this install. */
function installValues(): ContentValues {
	return { support: SUPPORT_EMAIL, legal: legalPagesEnabled() };
}

/** A content page (legal texts, docs) in the reader's language, English when there is no translation. */
export function legalPage(
	doc: LegalDocument,
	locale: string,
	values: ContentValues = installValues()
): { title: string; html: string } {
	const translated = files[`../../content/${doc.replace('/', `/${locale}/`)}.md`];
	const raw = translated ?? files[`../../content/${doc.replace('/', '/en/')}.md`];
	if (!raw) throw new Error(`Missing content page ${doc}`);
	const content = fillContent(raw, values);
	const title = analyzeNote(content).title;
	// The footnotes' words in the language of the text shown.
	const textLocale = translated && locale === 'pt-pt' ? 'pt-pt' : 'en';
	return {
		title,
		html: renderNote(content, {
			flavour: 'document',
			resolveLink: () => null,
			title,
			words: rendererWords(textLocale)
		})
	};
}
