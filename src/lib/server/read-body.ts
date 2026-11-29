/**
 * A request's body, or null when it is larger than `limit` bytes (stops reading there). When
 * `signal` aborts first, reading stops, the stream is cancelled and the signal's reason is thrown.
 */
export async function readBody(
	request: Request,
	limit: number,
	signal?: AbortSignal
): Promise<Uint8Array | null> {
	const declared = Number(request.headers.get('content-length'));
	if (declared > limit) return null;
	if (!request.body) return new Uint8Array();
	const reader = request.body.getReader();
	const stop = () => void reader.cancel(signal?.reason).catch(() => undefined);
	signal?.addEventListener('abort', stop, { once: true });
	if (signal?.aborted) stop();
	const chunks: Uint8Array[] = [];
	let size = 0;
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (signal?.aborted) throw signal.reason;
			if (done) break;
			size += value.byteLength;
			if (size > limit) {
				await reader.cancel();
				return null;
			}
			chunks.push(value);
		}
	} finally {
		signal?.removeEventListener('abort', stop);
	}
	const body = new Uint8Array(size);
	let offset = 0;
	for (const chunk of chunks) {
		body.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return body;
}
