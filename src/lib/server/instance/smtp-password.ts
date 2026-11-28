export interface SmtpAccount {
	host: string;
	port: number;
	user: string;
}

/**
 * The password to use for the SMTP account in the form. A password typed in the form always
 * wins. The saved one is reused only for the same server, port and user it was saved for:
 * pointing the form at another server must never send it there. `missing` says the person
 * has to type the password again.
 */
export function resolveSmtpPassword(
	typed: string,
	form: SmtpAccount,
	running: SmtpAccount & { password: string }
): { password: string; missing: boolean } {
	if (typed) return { password: typed, missing: false };
	const unchanged =
		form.host.trim().toLowerCase() === running.host.trim().toLowerCase() &&
		form.port === running.port &&
		form.user === running.user;
	if (unchanged) return { password: running.password, missing: false };
	return { password: '', missing: Boolean(running.password && form.user) };
}
