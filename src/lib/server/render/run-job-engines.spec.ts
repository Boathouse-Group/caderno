import { describe, expect, it, vi } from 'vitest';

// The worker imports only `run-job.ts`: loading either engine here fails the import below.
vi.mock('refractor/all', () => {
	throw new Error('the worker loaded refractor');
});
vi.mock('rehype-katex', () => {
	throw new Error('the worker loaded rehype-katex');
});
vi.mock('katex', () => {
	throw new Error('the worker loaded katex');
});

describe("the render worker's jobs", () => {
	it('run without the math and code engines', async () => {
		const { runJob } = await import('./run-job.ts');
		const content = '# A\n\n$x^2$ [[B]] ![[C]]\n\n```python\nprint(1)\n```';
		const [targets] = runJob({ kind: 'targets', notes: [{ path: 'A.md', content }] });
		expect(targets.links).toContain('B');
		expect(targets.embeds).toEqual(['C']);
		const parsed = runJob({
			kind: 'analyze',
			path: 'A.md',
			content,
			plainText: true,
			targets: { timeLimitMs: 60_000 }
		});
		expect(parsed.title).toBe('A');
		expect(parsed.targets).toBeDefined();
	});
});
