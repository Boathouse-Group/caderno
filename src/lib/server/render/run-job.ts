import { analyzeNote } from '#lib/markdown/extract.ts';
import { analyzeWithPlainText } from '#lib/markdown/plain.ts';
import { noteLinkTargets, noteTargetParts, renderNote } from '#lib/markdown/render.ts';
import { contextOptions } from '#lib/markdown/render-data.ts';
import type { RenderJob, RenderResult } from './jobs.ts';

/** Does one job of the render worker, on the thread that calls it. */
export function runJob<J extends RenderJob>(job: J): RenderResult<J>;
export function runJob(job: RenderJob): unknown {
	switch (job.kind) {
		case 'targets':
			return job.notes.map((note) =>
				noteLinkTargets(note.content, note.path, { title: note.title, words: job.words })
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
		case 'render':
			return renderNote(job.content, { ...contextOptions(job.context), ...job.words });
	}
}
