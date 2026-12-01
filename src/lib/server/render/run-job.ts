import { analyzeNote } from '#lib/markdown/extract.ts';
import { plainText } from '#lib/markdown/plain.ts';
import { noteLinkTargets, renderNote } from '#lib/markdown/render.ts';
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
		case 'analyze':
			return analyzeNote(job.content, job.path);
		case 'plain':
			return job.contents.map((content) => plainText(content));
		case 'render':
			return renderNote(job.content, { ...contextOptions(job.context), ...job.words });
	}
}
