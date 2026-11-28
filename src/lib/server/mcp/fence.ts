import { randomBytes } from 'node:crypto';

/**
 * Text that people wrote (note contents, paths, excerpts), wrapped as data for an assistant.
 * The begin and end lines carry a random code the text cannot know in advance, so a note
 * cannot close the block early and continue as if it were the server speaking. The
 * connector instructions explain the markers.
 */
export function fence(kind: string, body: string): string {
	let code: string;
	do code = randomBytes(8).toString('hex');
	while (body.includes(code));
	return `<<<begin ${kind} ${code}>>>\n${body}\n<<<end ${kind} ${code}>>>`;
}

/** A name someone chose, on one line and in quotes, so an assistant reads it as a label. */
export function quoted(text: string, max = 80): string {
	const line = text.replace(/\s+/g, ' ').trim();
	const short = [...line].length > max ? `${[...line].slice(0, max - 1).join('')}…` : line;
	return JSON.stringify(short);
}
