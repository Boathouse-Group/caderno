import { z } from 'zod';
import { CLIENT_AUTH_METHODS, MAX_REDIRECT_URIS, redirectLines } from '#lib/oauth-clients.ts';

/** Digits of the code in the sign-in email. */
export const SIGN_IN_CODE_LENGTH = 6;

/** Minutes the code and the link of one sign-in email work for. */
export const SIGN_IN_MINUTES = 10;

export const loginSchema = z.object({
	email: z.email().max(254),
	/** Tips and news by email: a separate consent, off by default. */
	marketing: z.boolean().default(false),
	/** Asked again from the code step: the consent given with the first request stays. */
	resend: z.boolean().default(false)
});

/** The code as typed, without the spaces or dashes a paste may bring. */
export function normalizeSignInCode(code: string): string {
	return code.replace(/[\s-]/g, '');
}

const codeDigits = new RegExp(`^\\d{${SIGN_IN_CODE_LENGTH}}$`);

/** The code from the sign-in email, for the address it was sent to. */
export const signInCodeSchema = z.object({
	email: z.email().max(254),
	code: z
		.string()
		.max(20)
		.refine((code) => codeDigits.test(normalizeSignInCode(code)))
});

/** The directory reviewers' account, the only one that signs in with a password. */
export const reviewLoginSchema = z.object({
	email: z.email().max(254),
	password: z.string().min(1).max(200)
});

/** What an assistant may do and see. Shared by OAuth connections and API tokens. */
const scopeShape = {
	name: z.string().trim().min(1).max(60),
	access: z.enum(['read', 'write']),
	folders: z.enum(['all', 'some']),
	folderIds: z.array(z.uuid()).default([])
};

const someFoldersNeedOne = {
	check: (v: { folders: 'all' | 'some'; folderIds: string[] }) =>
		v.folders === 'all' || v.folderIds.length > 0,
	params: { path: ['folderIds'], message: 'Choose at least one folder' }
};

export const connectSchema = z
	.object({
		...scopeShape,
		/** Revoke the active connection of the same app that has the same name. */
		replace: z.boolean().default(true)
	})
	.refine(someFoldersNeedOne.check, someFoldersNeedOne.params);

export const apiTokenSchema = z
	.object(scopeShape)
	.refine(someFoldersNeedOne.check, someFoldersNeedOne.params);

export const connectionIdSchema = z.object({ id: z.uuid() });

/** A new access and folder choice for an existing connection or API token. */
export const connectionEditSchema = z
	.object({
		id: z.uuid(),
		access: scopeShape.access,
		folders: scopeShape.folders,
		folderIds: scopeShape.folderIds
	})
	.refine(someFoldersNeedOne.check, someFoldersNeedOne.params);

/** A manual OAuth client: a name, its redirect addresses (one per line) and how it signs in. */
export const manualClientSchema = z.object({
	name: z.string().trim().min(1).max(60),
	redirectUris: z
		.string()
		.max(5000)
		.refine((text) => {
			const lines = redirectLines(text);
			return (
				lines.length > 0 &&
				lines.length <= MAX_REDIRECT_URIS &&
				lines.every((line) => line.length <= 2000 && URL.canParse(line))
			);
		}, 'One absolute address per line'),
	authMethod: z.enum(CLIENT_AUTH_METHODS).default('client_secret_basic')
});

export const clientIdSchema = z.object({ clientId: z.string().trim().min(1).max(200) });
