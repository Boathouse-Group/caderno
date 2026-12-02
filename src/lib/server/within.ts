/**
 * Waits for `work` for at most `ms`. Answers `'done'` when it ends first and `'timed out'` when
 * the time does, leaving `work` to run on; rejects with what `work` rejects with when that
 * happens first. The timer never keeps the process alive.
 */
export async function within(work: Promise<unknown>, ms: number): Promise<'done' | 'timed out'> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<'timed out'>((resolve) => {
		timer = setTimeout(resolve, ms, 'timed out');
		timer.unref();
	});
	try {
		return await Promise.race([work.then(() => 'done' as const), late]);
	} finally {
		clearTimeout(timer);
		// A rejection after the time ran out has nobody to tell.
		work.catch(() => {});
	}
}
