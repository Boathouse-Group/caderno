/**
 * An ordinary note of mixed markdown (headings, paragraphs, lists, links, wikilinks, code,
 * tables, callouts, math, footnotes), about `size` characters and the same each run. The cost
 * test of the note page (`render-cost.spec.ts`) and the worker cost script
 * (`scripts/worker-job-cost.ts`) measure on it.
 */
export function mixedNote(size: number): string {
	let seed = 1;
	const random = () => {
		seed = (seed * 1664525 + 1013904223) >>> 0;
		return seed / 2 ** 32;
	};
	const pick = <T>(items: T[]): T => items[Math.floor(random() * items.length)];
	const words =
		'the plan team week ship review roadmap client design server cache render link table code list task meeting decision question data page'.split(
			' '
		);
	const sentence = () => {
		const out: string[] = [];
		for (let i = 6 + Math.floor(random() * 14); i > 0; i--) {
			const r = random();
			if (r < 0.04)
				out.push(`[[${pick(['Roadmap', 'People/Ana', 'Missing'])}${r < 0.01 ? '#Goals' : ''}]]`);
			else if (r < 0.06) out.push(`[doc](${pick(['https://example.com', 'Other.md', '#Goals'])})`);
			else if (r < 0.08) out.push(`**${pick(words)}**`);
			else if (r < 0.1) out.push(`\`${pick(words)}()\``);
			else if (r < 0.11) out.push(`#${pick(['project/alpha', 'idea'])}`);
			else if (r < 0.115) out.push(`==${pick(words)}==`);
			else if (r < 0.118) out.push(`$x^${Math.floor(random() * 9)}$`);
			else out.push(pick(words));
		}
		return `${out.join(' ')}.`;
	};
	const blocks: (() => string)[] = [
		() => `## ${pick(words)} ${pick(words)}`,
		() => `${sentence()} ${sentence()} ${sentence()}`,
		() => `${sentence()} ${sentence()}`,
		() => [1, 2, 3].map(() => `- ${random() < 0.3 ? '[ ] ' : ''}${sentence()}`).join('\n'),
		() =>
			`\`\`\`ts\nconst a = ${Math.floor(random() * 100)};\nfunction f(x: number) {\n  return x * 2;\n}\n\`\`\``,
		() => `| a | b |\n|---|---|\n| ${pick(words)} | [[Roadmap]] |\n| ${pick(words)} | 2 |`,
		() => `> [!${pick(['note', 'tip', 'warning'])}] ${pick(words)}\n> ${sentence()}`,
		() => `$$\n\\frac{1}{${1 + Math.floor(random() * 5)}}\n$$`,
		() =>
			`${sentence()} A footnote[^1] and an inline one^[${pick(words)}]. ^b${Math.floor(random() * 1e6)}`
	];
	let note = '# Mixed note\n\n';
	while (note.length < size - 100) note += `${pick(blocks)()}\n\n`;
	return `${note}[^1]: The footnote.\n`;
}
