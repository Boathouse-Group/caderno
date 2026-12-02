import { analyzeNote } from '#lib/markdown/extract.ts';
import { targetsAt } from '#lib/markdown/obsidian.ts';
import { analyzeWithPlainText } from '#lib/markdown/plain.ts';
// The core, without the math and code engines: no job of the worker renders.
import { noteTargetParts } from '#lib/markdown/render-core.ts';
import type { RenderJob, RenderResult } from './jobs.ts';

/** Does one job of the render worker, on the thread that calls it. */
export function runJob<J extends RenderJob>(job: J): RenderResult<J>;
export function runJob(job: RenderJob): unknown {
	switch (job.kind) {
		case 'targets':
			// The same targets as a write stores, read for the note's place: no tree is kept.
			return job.notes.map((note) =>
				targetsAt(noteTargetParts(note.content, note.title), note.path, note.title)
			);
		case 'analyze': {
			const started = performance.now();
			const analysis = job.plainText
				? analyzeWithPlainText(job.content, job.path)
				: analyzeNote(job.content, job.path);
			// The targets cost about another analysis: past half the time, the job would be cut.
			if (!job.targets || performance.now() - started >= job.targets.timeLimitMs / 2) {
				return analysis;
			}
			return { ...analysis, targets: noteTargetParts(job.content, analysis.title) };
		}
	}
}
