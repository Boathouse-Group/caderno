// The settings file: the choices saved by the setup wizard and the instance settings page,
// plus the generated auth secret. scripts/start.ts loads it into the server's environment,
// and the app writes it. Only erasable TypeScript and node: built-ins, so Node's type
// stripping runs it inside the image. See wiki/decisions/0023-settings-file-and-restart.md.
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** Settings a person can change from the app. Other keys in the file are kept as they are. */
export const EDITABLE_SETTINGS = [
	'ORIGIN',
	'PUBLIC_APP_NAME',
	'SMTP_HOST',
	'SMTP_PORT',
	'SMTP_SECURE',
	'SMTP_USER',
	'SMTP_PASS',
	'MAIL_FROM',
	'SIGNUPS',
	'SIGNUP_ALLOW',
	'TEAM_CREATION',
	'OIDC_ISSUER',
	'OIDC_NAME',
	'OIDC_CLIENT_ID',
	'OIDC_CLIENT_SECRET'
] as const;

export type EditableSetting = (typeof EDITABLE_SETTINGS)[number];

/** Exit code with which the server asks scripts/start.ts to start it again with new settings. */
export const RESTART_EXIT_CODE = 75;

/** The saved values, or an empty object when the file does not exist yet. */
export function readSettingsFile(file: string): Record<string, string> {
	let text: string;
	try {
		text = readFileSync(file, 'utf8');
	} catch (err) {
		if ((err as { code?: string }).code === 'ENOENT') return {};
		throw err;
	}
	const parsed: unknown = JSON.parse(text);
	if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
		throw new Error(`${file} must hold a JSON object`);
	}
	const values: Record<string, string> = {};
	for (const [key, value] of Object.entries(parsed)) {
		if (typeof value === 'string') values[key] = value;
	}
	return values;
}

/** Replaces the file in one step, readable only by its owner: it holds secrets. */
export function writeSettingsFile(file: string, values: Record<string, string>): void {
	mkdirSync(path.dirname(file), { recursive: true });
	const temporary = `${file}.${process.pid}.tmp`;
	writeFileSync(temporary, `${JSON.stringify(values, null, '\t')}\n`, { mode: 0o600 });
	renameSync(temporary, file);
}

export interface ServerEnvironment {
	env: Record<string, string | undefined>;
	/** The saved values, with a new auth secret when one had to be generated. */
	saved: Record<string, string>;
	secretGenerated: boolean;
}

/** Variables the settings file manages; an empty value of one of them counts as not set. */
const MANAGED = ['BETTER_AUTH_SECRET', ...EDITABLE_SETTINGS] as const;

/**
 * DATABASE_URL from its parts, with the user and password percent-encoded so any password
 * works. Used when DATABASE_URL is not set and DB_HOST is (the Compose install).
 */
export function databaseUrlFromParts(env: Record<string, string | undefined>): string | undefined {
	if (!env.DB_HOST) return undefined;
	const user = encodeURIComponent(env.DB_USER || 'notebook');
	const password = encodeURIComponent(env.DB_PASSWORD ?? '');
	return `postgres://${user}:${password}@${env.DB_HOST}:${env.DB_PORT || 5432}/${env.DB_NAME || 'notebook'}`;
}

/**
 * The environment of one server run. A variable set in the environment wins over the saved
 * value, so an operator can pin any setting; the app shows pinned settings read-only. An
 * empty value (`${VAR:-}` in a Compose file, an empty key of a Secret) counts as not set.
 */
export function serverEnvironment(
	rawEnv: Record<string, string | undefined>,
	savedValues: Record<string, string>,
	file: string
): ServerEnvironment {
	const processEnv = { ...rawEnv };
	for (const key of MANAGED) if (processEnv[key] === '') delete processEnv[key];
	if (!processEnv.DATABASE_URL) delete processEnv.DATABASE_URL;
	const saved = { ...savedValues };
	let secretGenerated = false;
	if (!processEnv.BETTER_AUTH_SECRET && !saved.BETTER_AUTH_SECRET) {
		saved.BETTER_AUTH_SECRET = randomBytes(32).toString('hex');
		secretGenerated = true;
	}
	const pinned = EDITABLE_SETTINGS.filter((key) => processEnv[key] !== undefined);
	const env: Record<string, string | undefined> = {
		// Until the setup wizard saves the public address.
		ORIGIN: `http://localhost:${processEnv.PORT || 3000}`,
		DATABASE_URL: databaseUrlFromParts(processEnv),
		...saved,
		...processEnv,
		SETTINGS_FILE: file,
		SETTINGS_FROM_ENV: pinned.join(','),
		SETTINGS_RESTART: 'on',
		AUTH_SECRET_FROM_FILE: processEnv.BETTER_AUTH_SECRET ? '' : 'on'
	};
	return { env, saved, secretGenerated };
}
