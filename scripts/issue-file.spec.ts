import { describe, expect, it } from 'vitest';
import { isSafeButtonUrl, parseIssueFile } from './issue-file.ts';

const withUrl = (url: string, origin?: string) =>
	parseIssueFile(`---\nsubject: x\nbutton: Go\nurl: "${url}"\n---\nBody`, 'a.md', origin);

describe('issue files (flow H)', () => {
	it('reads the subject, the button and the markdown body', () => {
		const issue = parseIssueFile(
			'---\nsubject: Versão 1.2\nbutton: Ver as novidades\nurl: /notes\n---\n\n## O que muda\n\n- Pesquisa mais rápida\n',
			'pt.md'
		);
		expect(issue).toEqual({
			subject: 'Versão 1.2',
			body: '## O que muda\n\n- Pesquisa mais rápida',
			button: { label: 'Ver as novidades', url: '/notes' }
		});
		expect(parseIssueFile('---\nsubject: Hi\n---\nBody', 'en.md').button).toBeNull();
	});

	it('refuses files that would make a broken email', () => {
		expect(() => parseIssueFile('No front matter', 'a.md')).toThrow('front matter');
		expect(() => parseIssueFile('---\ntitle: x\n---\nBody', 'a.md')).toThrow('subject');
		expect(() => parseIssueFile('---\nsubject: x\n---\n\n', 'a.md')).toThrow('body');
		expect(() => parseIssueFile('---\nsubject: x\nbutton: Go\n---\nBody', 'a.md')).toThrow('both');
		expect(() =>
			parseIssueFile('---\nsubject: x\nbutton: Go\nurl: javascript:alert(1)\n---\nBody', 'a.md')
		).toThrow('https://');
	});

	it('lets a button lead only to an https address or a path of the app', () => {
		for (const ok of ['/notes', '/settings/plan?x=1', 'https://example.org/news']) {
			expect(isSafeButtonUrl(ok)).toBe(true);
			expect(isSafeButtonUrl(ok, 'https://notes.example.com')).toBe(true);
		}
		for (const bad of [
			'//evil.example/x',
			'/\\evil.example',
			'/\\/evil.example',
			'/\t/evil.example',
			'http://example.org',
			'javascript:alert(1)',
			'notes',
			'https://',
			''
		]) {
			expect(isSafeButtonUrl(bad), bad).toBe(false);
			expect(isSafeButtonUrl(bad, 'https://notes.example.com'), bad).toBe(false);
		}
		expect(() => withUrl('//evil.example/x')).toThrow('path of the app');
		expect(() => withUrl('/\\\\evil.example', 'https://notes.example.com')).toThrow(
			'path of the app'
		);
		expect(withUrl('/notes', 'https://notes.example.com').button?.url).toBe('/notes');
	});
});
