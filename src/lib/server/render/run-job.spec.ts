import { describe, expect, it } from 'vitest';
import { noteTargetParts } from '#lib/markdown/render.ts';
import { runJob } from './run-job.ts';

describe('the analyze job', () => {
	const job = { kind: 'analyze', path: 'A.md', content: '# A\n\n[[B]] ![[C]] [d](D.md)' } as const;

	it('lists the targets only when the analysis used less than half of the time limit', () => {
		expect(runJob({ ...job, targets: { timeLimitMs: 60_000 } }).targets).toEqual(
			noteTargetParts(job.content)
		);
		expect(runJob({ ...job, targets: { timeLimitMs: 0 } }).targets).toBeUndefined();
		expect(runJob(job).targets).toBeUndefined();
	});
});
