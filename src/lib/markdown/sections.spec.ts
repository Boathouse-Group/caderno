import { describe, expect, it } from 'vitest';
import { findSection, SectionError, sectionOutline } from './sections';

const LOG = '# Log\n## 2026-11-28\n### Detail\ntext A\n## 2026-11-29\n### Detail\ntext B\n';

function errorOf(content: string, value: string): string {
	try {
		findSection(content, value);
	} catch (err) {
		if (err instanceof SectionError) return err.message;
		throw err;
	}
	throw new Error(`${JSON.stringify(value)} chose a section`);
}

describe('choosing a section', () => {
	it('chooses a unique heading by its text, without case or leading #', () => {
		expect(findSection(LOG, 'log').line).toBe(1);
		expect(findSection(LOG, '## 2026-11-29').line).toBe(5);
	});

	it('chooses a repeated heading by its path through parent headings', () => {
		expect(findSection(LOG, '2026-11-28 > Detail').line).toBe(3);
		expect(findSection(LOG, '2026-11-29 > Detail').line).toBe(6);
		expect(findSection(LOG, '## 2026-11-29 > ### detail').line).toBe(6);
		expect(findSection(LOG, 'Log > 2026-11-29 > Detail').line).toBe(6);
	});

	it('lets a path skip heading levels, in the order of the headings', () => {
		const note = '# Log\n## Day 1\n### Detail\n#### Note\na\n## Day 2\n### Detail\n#### Note\nb\n';
		expect(findSection(note, 'Day 2 > Note').line).toBe(8);
		expect(findSection(note, 'Log > Day 1 > Note').line).toBe(4);
		expect(errorOf(note, 'Note > Day 2')).toMatch(/^No section matches "Note > Day 2"/);
	});

	it('takes the whole value as one heading text first', () => {
		const note = '# A > B\nx\n# A\n## B\ny\n';
		expect(findSection(note, 'A > B').line).toBe(1);
		expect(findSection(note, 'a > b').line).toBe(1);
	});

	it('says how to find the values when nothing matches', () => {
		expect(errorOf(LOG, 'Missing')).toBe(
			'No section titled "Missing". Call read_note with outline=true to see the headings.'
		);
		expect(errorOf(LOG, '2026-11-30 > Detail')).toBe(
			'No section matches "2026-11-30 > Detail". In a heading path, each heading must be inside the section of the heading before it. Call read_note with outline=true to see the section value of every heading.'
		);
		expect(errorOf(LOG, '2026-11-29 >  > Detail')).toMatch(/^No section matches/);
	});

	it('lists the value of each match when several headings match', () => {
		expect(errorOf(LOG, 'Detail')).toBe(
			[
				'Several sections match "Detail". Pass one of these values as section:',
				'- "2026-11-28 > Detail" (line 3)',
				'- "2026-11-29 > Detail" (line 6)'
			].join('\n')
		);
	});

	it('sends headings with the same path to old_text, with the nearest parent a value chooses', () => {
		const note =
			'# Log\n## 2026-11-29\n### Detail\na\n## 2026-11-29\n### Detail\nb\n## 2026-11-30\n### Detail\nc\n';
		const same = (line: number) =>
			`- line ${line}: no section value chooses only this heading, because each heading path to it also leads to another heading. To change its text, use operation "replace" with old_text, and section "Log" or no section.`;
		expect(errorOf(note, 'Detail')).toBe(
			[
				'Several sections match "Detail". Pass one of these values as section:',
				same(3),
				same(6),
				'- "2026-11-30 > Detail" (line 9)'
			].join('\n')
		);
		expect(errorOf(note, '2026-11-29 > Detail')).toBe(
			[
				'Several sections match "2026-11-29 > Detail". Pass one of these values as section:',
				same(3),
				same(6)
			].join('\n')
		);
		expect(errorOf('# X\na\n# X\nb\n', 'X')).toContain('and no section.');
	});

	it('lists at most 20 matches', () => {
		const note = Array.from({ length: 25 }, (_, i) => `# Day ${i}\n## Detail\n`).join('');
		const lines = errorOf(note, 'Detail').split('\n');
		expect(lines).toHaveLength(22);
		expect(lines[20]).toBe('- "Day 19 > Detail" (line 40)');
		expect(lines[21]).toBe(
			'- … 5 more: call read_note with outline=true to see every section value.'
		);
	});
});

describe('the outline gives the value that chooses each heading', () => {
	it('gives the text of a unique heading and the shortest path of a repeated one', () => {
		expect(sectionOutline(LOG)).toEqual([
			{ depth: 1, text: 'Log', line: 1, section: 'Log' },
			{ depth: 2, text: '2026-11-28', line: 2, section: '2026-11-28' },
			{ depth: 3, text: 'Detail', line: 3, section: '2026-11-28 > Detail' },
			{ depth: 2, text: '2026-11-29', line: 5, section: '2026-11-29' },
			{ depth: 3, text: 'Detail', line: 6, section: '2026-11-29 > Detail' }
		]);
	});

	it('prefers the nearest parent among paths of the same length', () => {
		const note = '# P1\n## Q1\n### X\n# P2\n## Q2\n### X\n';
		expect(sectionOutline(note).map((h) => h.section)).toEqual([
			'P1',
			'Q1',
			'Q1 > X',
			'P2',
			'Q2',
			'Q2 > X'
		]);
	});

	it('uses two parents when one is not enough', () => {
		const note = '# A\n## Day\n### X\n# B\n## Day\n### X\n## Other\n### X\n';
		expect(sectionOutline(note).map((h) => h.section)).toEqual([
			'A',
			'A > Day',
			'A > X',
			'B',
			'B > Day',
			'B > Day > X',
			'Other',
			'Other > X'
		]);
	});

	it('gives null when every path to a heading also leads to another one', () => {
		const sameName = '# Log\n## Day\n### X\n## Day\n### X\n';
		expect(sectionOutline(sameName).map((h) => h.section)).toEqual(['Log', null, null, null, null]);
		// "A > X" also reaches the X under B, which is inside A's section too.
		const deeper = '# A\n## X\n## B\n### X\n';
		expect(sectionOutline(deeper).map((h) => h.section)).toEqual(['A', null, 'B', 'B > X']);
	});

	it('quotes a heading that starts with # so the value still chooses it', () => {
		const note = '# Notes\n## #tag\nx\n';
		const [, tag] = sectionOutline(note);
		expect(tag.section).toBe('# #tag');
		expect(findSection(note, '# #tag').line).toBe(2);
	});

	it('never gives a path value that an exact heading text would take', () => {
		const note = '# A > X\n# A\n## X\n# B\n## X\n';
		const outline = sectionOutline(note);
		// "A > X" names the first heading, so the X under A has no value.
		expect(outline.map((h) => h.section)).toEqual(['A > X', 'A', null, 'B', 'B > X']);
	});

	it('gives values that choose their own heading', () => {
		const note = [
			'---',
			'title: Log',
			'---',
			'# Log',
			'## Week 1',
			'### Monday',
			'#### Done',
			'#### Next',
			'### Tuesday',
			'#### Done',
			'## Week 2',
			'### Monday',
			'#### Done',
			'#### Next',
			'## Notes',
			'### Monday',
			''
		].join('\n');
		const outline = sectionOutline(note);
		for (const h of outline) {
			expect(h.section, `line ${h.line}`).not.toBeNull();
			expect(findSection(note, h.section as string).line).toBe(h.line);
		}
		expect(outline.find((h) => h.line === 13)?.section).toBe('Week 2 > Done');
	});
});
