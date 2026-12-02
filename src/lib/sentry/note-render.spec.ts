import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Sentry from '@sentry/sveltekit';
import type { RenderProblem } from '#lib/notes/render-problem.ts';
import { captureNoteRender } from './browser.ts';

vi.mock('@sentry/sveltekit', () => ({
	init: vi.fn(),
	captureMessage: vi.fn(),
	handleErrorWithSentry: vi.fn(() => vi.fn())
}));

beforeEach(() => {
	vi.mocked(Sentry.captureMessage).mockClear();
});

describe('captureNoteRender', () => {
	it('sends a warning that groups by status and phase, with the three values as tags', () => {
		captureNoteRender({ status: 'timed-out', phase: 'work', size: '100-250 KB' });
		expect(Sentry.captureMessage).toHaveBeenCalledWith('Note render timed-out', {
			level: 'warning',
			tags: {
				'note_render.status': 'timed-out',
				'note_render.phase': 'work',
				'note_render.size': '100-250 KB'
			},
			fingerprint: ['note-render', 'timed-out', 'work']
		});
	});

	it('adds the name of the error that threw in the worker as a tag, and no message', () => {
		captureNoteRender({ status: 'failed', phase: 'work', size: '0-10 KB', error: 'RangeError' });
		const [, options] = vi.mocked(Sentry.captureMessage).mock.calls[0];
		expect(options).toMatchObject({
			tags: { 'note_render.phase': 'work', 'note_render.error': 'RangeError' },
			fingerprint: ['note-render', 'failed', 'work']
		});
		captureNoteRender({ status: 'failed', phase: 'load', size: '0-10 KB' });
		const [, without] = vi.mocked(Sentry.captureMessage).mock.calls[1];
		expect(Object.keys((without as { tags: object }).tags)).not.toContain('note_render.error');
	});

	it('holds no path and no text of the note, even when the problem carries them', () => {
		const problem = {
			status: 'failed',
			phase: 'load',
			size: '0-10 KB',
			path: 'Private/Secret plans.md',
			content: 'The secret text of the note'
		} as RenderProblem;
		captureNoteRender(problem);
		const sent = JSON.stringify(vi.mocked(Sentry.captureMessage).mock.calls);
		expect(sent).not.toContain('Secret plans');
		expect(sent).not.toContain('secret text');
	});
});
