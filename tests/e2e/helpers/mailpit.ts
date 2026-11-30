/** Reads emails from the development MailPit through its REST API (/api/v1). */
const MAILPIT_URL = process.env.MAILPIT_URL ?? 'http://localhost:8025';

interface MessageSummary {
	ID: string;
	Subject: string;
	Created: string;
}

async function api<T>(path: string): Promise<T> {
	const res = await fetch(new URL(`/api/v1${path}`, MAILPIT_URL));
	if (!res.ok) throw new Error(`MailPit ${path} answered ${res.status}`);
	return (await res.json()) as T;
}

async function messagesTo(to: string): Promise<MessageSummary[]> {
	const { messages } = await api<{ messages: MessageSummary[] }>(
		`/search?query=${encodeURIComponent(`to:"${to}"`)}&limit=20`
	);
	return messages;
}

/** IDs of the emails already sent to `to`, so a later wait can skip them. */
export async function existingEmailIds(to: string): Promise<Set<string>> {
	return new Set((await messagesTo(to)).map((m) => m.ID));
}

/** The welcome email's subject in both languages. The email tick sends it after the sign-up. */
export const isWelcomeEmail = (subject: string) =>
	/^(Your notebook is ready|O teu caderno está pronto)$/.test(subject);

/**
 * Waits for the newest email sent to `to` that is not in `exclude`, and returns its plain-text
 * body. Without `subject` it skips the welcome email, which arrives from the email tick at a
 * moment of its own.
 */
export async function waitForEmail(
	to: string,
	timeoutMs = 30_000,
	exclude: Set<string> = new Set(),
	subject: (s: string) => boolean = (s) => !isWelcomeEmail(s)
): Promise<{ subject: string; text: string }> {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		const fresh = (await messagesTo(to)).find((m) => !exclude.has(m.ID) && subject(m.Subject));
		if (fresh) {
			const message = await api<{ Subject: string; Text: string }>(`/message/${fresh.ID}`);
			return { subject: message.Subject, text: message.Text };
		}
		await new Promise((r) => setTimeout(r, 500));
	}
	throw new Error(`No email for ${to} within ${timeoutMs} ms`);
}

/** The sign-in code of a sign-in email: the line that is only six digits, above the link. */
export function signInCode(text: string): string {
	const code = /^(\d{6})$/m.exec(text)?.[1];
	if (!code) throw new Error('No sign-in code in the email');
	return code;
}

export function firstLink(text: string, pathFragment: string): string {
	const link = text.match(/https?:\/\/\S+/g)?.find((l) => l.includes(pathFragment));
	if (!link) throw new Error(`No link containing ${pathFragment} in the email`);
	return link;
}
