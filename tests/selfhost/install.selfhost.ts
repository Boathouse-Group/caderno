import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { axeFindings, describeFindings } from '../e2e/helpers/axe';
import { checksumSql, GENERATE_SQL, NOTES_PER_PERSON, PEOPLE, personEmail } from './generated-data';

/** Each step of the wizard passes the accessibility audit (WCAG 2.1 AA). */
async function expectAccessible(page: Page, label: string): Promise<void> {
	const found = await axeFindings(page, label);
	expect(found, describeFindings(found)).toEqual([]);
}

/**
 * From a clean copy of the repository, the documented single command brings up the app and
 * its database, and the setup wizard leads to a signed-in admin. Nothing else answers before
 * that, and afterwards a stranger cannot sign up on the invite-only instance. Then the
 * documented backup of both volumes restores into an empty install. Last, a dump of generated
 * people and notes restores into a new database by the restore runbook, the accounts deleted
 * after the dump are deleted again, and a restored person signs in and reads a note.
 *
 * The image is built from the copy with the override compose.build.yaml, the documented build
 * from source, so the test runs the code under test and never the published image.
 *
 * The browser opens the app at http://localhost, as on the machine that runs it: plain http
 * works only on loopback addresses. The wizard moves the public address to 127.0.0.1, which
 * exercises the restart at a new address, where the setup code is asked for again. The
 * database password is not URL-safe, and empty variables are passed as a Compose file passes
 * them.
 *
 * SELFHOST_SOURCE=clone (default) clones HEAD; `working-tree` copies the tracked and
 * untracked files that git does not ignore, to test changes before they are committed.
 * SELFHOST_PORT is the published port. SELFHOST_DOCKER_HOST names the machine where Docker
 * publishes it when that is not this one (a container using the host's Docker): the test
 * then forwards the port from this machine's loopback. SELFHOST_KEEP=1 leaves the
 * containers and the copy for inspection.
 */

const repo = process.cwd();
const port = Number(process.env.SELFHOST_PORT ?? 3917);
const firstURL = `http://localhost:${port}`;
const publicURL = `http://127.0.0.1:${port}`;
const project = `notebook-selfhost-${process.pid}`;
const brand = 'Selfhost Test Notebook';
const adminEmail = 'admin@example.test';
const strangerEmail = 'stranger@example.test';
const dbPassword = 'p@ss:w/rd #1%';

let dir = '';
const forwarders: net.Server[] = [];

const HOST_VARIABLES = [
	'PATH',
	'HOME',
	'USER',
	'TMPDIR',
	'XDG_RUNTIME_DIR',
	'DOCKER_HOST',
	'DOCKER_CONFIG',
	'DOCKER_CONTEXT'
];

function hostEnvironment(): NodeJS.ProcessEnv {
	return Object.fromEntries(
		HOST_VARIABLES.filter((key) => process.env[key] !== undefined).map((key) => [
			key,
			process.env[key]
		])
	);
}

function run(command: string, args: string[], timeout = 60_000, input?: string): string {
	return execFileSync(command, args, {
		cwd: dir,
		input,
		env: {
			// A clean machine: only what Docker itself needs, none of the app's variables
			// (CI sets PUBLIC_APP_NAME, SMTP_HOST and others for the other jobs).
			...hostEnvironment(),
			COMPOSE_PROJECT_NAME: project,
			COMPOSE_FILE: 'compose.yaml:compose.build.yaml',
			APP_PORT: String(port),
			// Docker on another machine: its loopback is not ours, so publish on every interface.
			...(process.env.SELFHOST_DOCKER_HOST ? { APP_BIND: '0.0.0.0' } : {}),
			DB_PASSWORD: dbPassword,
			// Empty counts as not set: the secret is generated and nothing is pinned.
			BETTER_AUTH_SECRET: '',
			ORIGIN: '',
			SMTP_HOST: ''
		},
		encoding: 'utf8',
		maxBuffer: 64 * 1024 * 1024,
		timeout
	});
}

const appLog = () => run('docker', ['compose', 'logs', '--no-color', 'app']);

function copySource(): void {
	dir = mkdtempSync(path.join(tmpdir(), 'notebook-selfhost-'));
	if (process.env.SELFHOST_SOURCE === 'working-tree') {
		const files = execFileSync('git', ['ls-files', '-z', '-co', '--exclude-standard'], {
			cwd: repo
		});
		execFileSync('tar', ['-c', '--null', '-T', '-', '-f', path.join(dir, '.source.tar')], {
			cwd: repo,
			input: files
		});
		run('tar', ['-x', '-f', '.source.tar']);
		rmSync(path.join(dir, '.source.tar'));
	} else {
		execFileSync('git', ['clone', '--quiet', repo, dir]);
	}
}

/** Makes the published port answer on this machine's loopback addresses. */
async function forwardLoopback(target: string): Promise<void> {
	for (const host of ['127.0.0.1', '::1']) {
		const server = net.createServer((client) => {
			const upstream = net.connect(port, target);
			// Let what was already received reach the browser when the app goes away.
			client.on('error', () => upstream.destroy());
			upstream.on('error', () => client.end());
			client.pipe(upstream).pipe(client);
		});
		const listening = await new Promise<boolean>((done) => {
			server.once('error', () => done(false));
			server.listen(port, host, () => done(true));
		});
		// A machine without IPv6 loopback still answers on 127.0.0.1.
		if (listening) forwarders.push(server);
	}
	if (forwarders.length === 0) throw new Error(`cannot listen on loopback port ${port}`);
}

async function status(url: string): Promise<number> {
	try {
		return (await fetch(url)).status;
	} catch {
		return 0;
	}
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
	test.setTimeout(20 * 60_000);
	copySource();
	if (process.env.SELFHOST_DOCKER_HOST) await forwardLoopback(process.env.SELFHOST_DOCKER_HOST);
	// The documented install command from source, run in the fresh copy.
	run('docker', ['compose', 'up', '-d', '--build'], 15 * 60_000);
	await expect
		.poll(() => status(`${firstURL}/healthz`), { timeout: 180_000, intervals: [1000] })
		.toBe(200);
});

test.afterAll(() => {
	for (const server of forwarders) server.close();
	if (process.env.SELFHOST_KEEP || !dir) return;
	try {
		run('docker', ['compose', 'down', '--volumes', '--rmi', 'local'], 120_000);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('before setup, only the setup page answers', async ({ page, request }) => {
	await page.goto(`${firstURL}/login`);
	await expect(page).toHaveURL(`${firstURL}/setup`);
	await page.goto(`${firstURL}/notes`);
	await expect(page).toHaveURL(`${firstURL}/setup`);

	// The sign-in page's form is the way to ask for a sign-in email.
	const signIn = await request.post(`${firstURL}/login`, {
		form: { email: strangerEmail },
		headers: { origin: firstURL }
	});
	expect(signIn.status()).toBe(503);
	expect((await request.post(`${firstURL}/mcp`, { data: {} })).status()).toBe(503);
	expect(await status(`${firstURL}/.well-known/oauth-authorization-server`)).toBe(503);
	// The icons the wizard's pages link to, bundled in the image, answer too.
	expect(await status(`${firstURL}/favicon.ico`)).toBe(200);
	expect(await status(`${firstURL}/favicon.svg`)).toBe(200);
});

test('behind a proxy that rewrites Host, the wizard accepts the address the browser used', async ({
	request
}) => {
	const form = { code: '0000-0000-0000-0000' };
	const proxied = await request.post(`${firstURL}/setup?/code`, {
		form,
		headers: { origin: 'https://notes.example.com', 'x-forwarded-host': 'notes.example.com' }
	});
	expect(proxied.status()).not.toBe(403);
	const crossSite = await request.post(`${firstURL}/setup?/code`, {
		form,
		headers: { origin: 'https://evil.example.com' }
	});
	expect(crossSite.status()).toBe(403);
});

test('the setup wizard leads to a signed-in admin', async ({ page }) => {
	test.setTimeout(5 * 60_000);
	const code = [...appLog().matchAll(/setup code ([0-9a-f]{4}(?:-[0-9a-f]{4}){3})/g)].at(-1)?.[1];
	expect(code, 'the setup code is printed in the log').toBeTruthy();

	await page.goto(`${firstURL}/setup`);
	await expect(page.getByRole('heading', { name: 'Enter the setup code' })).toBeVisible();
	await page.getByLabel('Setup code').fill('0000-0000-0000-0000');
	await page.getByRole('button', { name: 'Continue' }).click();
	await expect(page.getByText('That is not the setup code.')).toBeVisible();
	await expectAccessible(page, 'setup code (wrong)');
	await page.getByLabel('Setup code').fill(code!);
	await page.getByRole('button', { name: 'Continue' }).click();

	// Settings: the address the browser used is proposed as the public address.
	await expect(page.getByRole('heading', { name: 'Settings for this notebook' })).toBeVisible();
	const address = page.getByLabel('Public address');
	await expect(address).toHaveValue(firstURL);
	await page.getByLabel('Name of the notebook').fill(brand);
	await expect(page.getByRole('radio', { name: /By invitation/ })).toBeChecked();
	// SMTP is offered first; personal-use mode shows its warning.
	await expect(page.getByLabel('SMTP server', { exact: true })).toBeVisible();
	await page.getByText('No email, personal use only').click();
	await expect(page.getByTestId('log-mode-warning')).toContainText(
		'anyone who can read that log can sign in as anyone'
	);
	await expectAccessible(page, 'setup settings');
	// Plain http on another machine would stop the app from starting: refused.
	await address.fill('http://10.0.0.5:3000');
	const refused = page.waitForResponse(
		(r) => r.url().endsWith('?/settings') && r.request().method() === 'POST'
	);
	await page.getByRole('button', { name: 'Save and continue' }).click();
	expect((await refused).status()).toBe(400);
	await expect(address).toHaveAttribute('aria-invalid', 'true');
	// The field's error; the same text also goes to the screen-reader announcer.
	await expect(
		page.locator('[data-slot="field-error"]', {
			hasText: 'Write an https:// address without a path. Plain http:// works only for localhost.'
		})
	).toBeVisible();
	await expectAccessible(page, 'setup settings (invalid address)');
	// A valid address that does not reach this app is not saved: nothing restarts.
	await address.fill('http://127.0.0.1:1');
	await page.getByRole('button', { name: 'Save and continue' }).click();
	await expect(page.getByTestId('address-unverified')).toBeVisible();
	await expect(page.getByTestId('restarting')).toBeHidden();
	// Nor is a changed address posted without the proof read from its /healthz.
	const unproved = await page.request.post(`${firstURL}/setup?/settings`, {
		form: {
			appName: brand,
			origin: 'http://127.0.0.1:1',
			signups: 'invite-only',
			mail: 'log',
			smtpPort: '587',
			smtpSecurity: 'starttls'
		},
		headers: { origin: firstURL }
	});
	expect(unproved.status()).toBe(400);
	expect(appLog()).not.toContain('instance settings saved');

	await address.fill(publicURL);
	await expect(address).toHaveValue(publicURL);
	await expect(address).not.toHaveAttribute('aria-invalid', 'true');
	await page.getByRole('button', { name: 'Save and continue' }).click();

	// The app restarts with the saved settings and the page goes on by itself, at the new
	// address. The setup code does not travel with it: the wizard asks for it again.
	await expect(page.getByTestId('restarting')).toBeVisible();
	await expect(page.getByTestId('code-moved')).toBeVisible({ timeout: 120_000 });
	await expect(page).toHaveURL(`${publicURL}/setup?moved=1`);
	expect(page.url()).not.toContain(code!);
	expect(appLog()).toContain('Settings saved: starting the server again.');
	await page.getByLabel('Setup code').fill(code!);
	await page.getByRole('button', { name: 'Continue' }).click();
	await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
	await expect(page).toHaveURL(`${publicURL}/setup`);
	await expect(page).toHaveTitle(`Set up ${brand}`);
	await expectAccessible(page, 'setup account');

	await page.getByLabel('Your name').fill('Admin');
	await page.getByLabel('Your email').fill(adminEmail);
	await page.getByRole('button', { name: 'Create the account and sign in' }).click();
	await expect(page).toHaveURL(`${publicURL}/notes`);
	await expect(page).toHaveTitle(new RegExp(brand));

	// The old Instance tab's address leads to the Admin tab, which holds the same settings.
	await page.goto(`${publicURL}/settings/instance`);
	await expect(page).toHaveURL(`${publicURL}/settings/admin`);
	await expect(page.getByRole('heading', { name: 'This notebook' })).toBeVisible();
	await expect(page.getByLabel('Name of the notebook')).toHaveValue(brand);
	await expect(page.getByLabel('Public address')).toHaveValue(publicURL);
	await expectAccessible(page, '/settings/admin');
	await page.screenshot({ path: 'test-results/selfhost/instance-settings.png', fullPage: true });
});

test('after setup, a stranger cannot sign up and the wizard is gone', async ({ page }) => {
	await page.goto(`${publicURL}/setup`);
	await expect(page).toHaveURL(`${publicURL}/login`);
	// A self-hosted install keeps the invitation wording; only the hosted service opens soon.
	await expect(page.getByTestId('login-signup-notice')).toHaveText(
		'Accounts on this notebook are by invitation. If you have none, ask its admin.'
	);
	await expect(page.getByText('opens soon')).toHaveCount(0);
	await page.getByLabel('Your email').fill(strangerEmail);
	await page.getByRole('button', { name: 'Send me a code' }).click();
	// The page looks the same as for a member, so it reveals nobody's account.
	await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
	await expect(page.getByTestId('login-sent-opening-soon')).toHaveCount(0);
	// In personal-use mode a sent email would be in the log; this one was never sent.
	await expect.poll(appLog).toContain('sign-in email not sent: sign-ups are by invitation');
	expect(appLog()).not.toContain(strangerEmail);
});

test('the install serves none of the company texts and links to none', async ({ page }) => {
	// The privacy policy and the terms are the hosted service's: not found here.
	for (const path of ['/privacidade', '/termos']) {
		expect((await page.goto(`${publicURL}${path}`))?.status(), path).toBe(404);
	}
	// No page links to them: the footer of the public site, the short one of the app, the docs.
	for (const path of ['/', '/self-hosted', '/login', '/ajuda/conector']) {
		const response = await page.goto(`${publicURL}${path}`, { waitUntil: 'networkidle' });
		expect(response?.status(), path).toBe(200);
		await expect(page.locator('a[href="/privacidade"], a[href="/termos"]'), path).toHaveCount(0);
		await expect(page.getByRole('navigation', { name: 'Legal' }), path).toHaveCount(0);
		await expect(page.getByRole('contentinfo'), path).toBeVisible();
	}
	// The connector documentation has no support section and none of our addresses.
	await expect(page.getByRole('heading', { level: 2, name: 'Support' })).toHaveCount(0);
	await expect(page.getByRole('main')).not.toContainText('caderno.io');
	await expect(page.getByRole('main')).not.toContainText('privacy policy');
});

/** The backup and restore commands of wiki/features/self-hosting.md, as written there. */
const BACKUP = [
	'docker compose exec -T db pg_dump -U notebook -d notebook --format=custom > caderno-db.dump',
	'docker compose exec -T app tar -c -f - -C /data . > caderno-data.tar'
];
/** The check before `down --volumes`, as written there. */
const CHECK =
	'docker compose exec -T db pg_restore -f /dev/null < caderno-db.dump && tar -tf caderno-data.tar >/dev/null';
const RESTORE = [
	'docker compose up -d --wait db',
	'docker compose exec -T db pg_restore -U notebook -d notebook < caderno-db.dump',
	'docker compose run --rm --no-deps -T app tar -x -f - -C /data < caderno-data.tar',
	'docker compose up -d'
];

test('the backup of both volumes restores into an empty install', async ({ page }) => {
	test.setTimeout(5 * 60_000);
	// Each command must end with 0 (`run` throws otherwise), and the files must read back.
	for (const command of BACKUP) run('sh', ['-c', command], 120_000);
	run('sh', ['-c', CHECK], 120_000);
	run('docker', ['compose', 'down', '--volumes'], 120_000);
	for (const command of RESTORE) run('sh', ['-c', command], 180_000);
	await expect
		.poll(() => status(`${publicURL}/healthz`), { timeout: 180_000, intervals: [1000] })
		.toBe(200);

	// The settings volume: setup stays done, with the saved name and address.
	await page.goto(`${publicURL}/setup`);
	await expect(page).toHaveURL(`${publicURL}/login`);
	await expect(page).toHaveTitle(new RegExp(brand));
	// The database: the admin still has an account, so the sign-in email goes to the log.
	await page.getByLabel('Your email').fill(adminEmail);
	await page.getByRole('button', { name: 'Send me a code' }).click();
	await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
	await expect.poll(appLog).toContain(adminEmail);
});

/** The restore of wiki/operations/restore.md for Compose, as written there, step by step. */
const RUNBOOK = {
	stop: 'docker compose stop app',
	keepHashes:
		'docker compose exec -T db pg_dump -U notebook -d notebook --data-only --inserts --on-conflict-do-nothing -t deleted_account > deleted-accounts.sql',
	restore: [
		'docker compose exec -T db createdb -U notebook notebook_restore',
		'docker compose exec -T db pg_restore -U notebook -d notebook_restore --exit-on-error < caderno-db.dump'
	],
	check: `docker compose exec -T db psql -U notebook -d notebook_restore -c 'select count(*) as people from "user"' -c 'select count(*) as notes, max(updated_at) as last_write from note'`,
	switch: `docker compose exec -T db psql -U notebook -d postgres -v ON_ERROR_STOP=1 -c 'ALTER DATABASE notebook RENAME TO notebook_before_restore' -c 'ALTER DATABASE notebook_restore RENAME TO notebook'`,
	redelete: [
		'docker compose exec -T db psql -U notebook -d notebook -v ON_ERROR_STOP=1 < deleted-accounts.sql',
		'docker compose run --rm --no-deps -T app node scripts/delete-account.ts --redelete-from-hashes',
		'docker compose run --rm --no-deps -T app node scripts/delete-account.ts --redelete-from-hashes --delete'
	],
	start: 'docker compose up -d --wait',
	cleanUp: [
		'rm deleted-accounts.sql',
		`docker compose exec -T db psql -U notebook -d postgres -c 'DROP DATABASE notebook_before_restore'`
	]
};

/** Runs SQL in the install's database, and answers what psql prints, one row per line. */
function psql(sql: string, database = 'notebook'): string {
	const args = ['compose', 'exec', '-T', 'db', 'psql', '-U', 'notebook', '-d', database];
	return run('docker', [...args, '-v', 'ON_ERROR_STOP=1', '-q', '-A', '-t'], 300_000, sql);
}

/** The text of the last email the app wrote to its log for `email` (personal-use mode). */
function lastEmailTo(email: string): string | undefined {
	const lines = appLog()
		.split('\n')
		.filter((line) => line.includes(`"to":"${email}"`));
	const line = lines.at(-1);
	return line ? (JSON.parse(line.slice(line.indexOf('{'))) as { text: string }).text : undefined;
}

const seconds = (started: number) => Math.round((performance.now() - started) / 100) / 10;

test('a dump of generated data restores into a new database by the runbook, and the app serves it', async ({
	page
}) => {
	test.setTimeout(15 * 60_000);
	psql(GENERATE_SQL);
	const deleted = ['gen-3', 'gen-5'];
	const before = psql(checksumSql());
	const beforeWithoutDeleted = psql(checksumSql(deleted));

	run('sh', ['-c', BACKUP[0]], 300_000);
	const dumpBytes = Number(run('sh', ['-c', 'wc -c < caderno-db.dump']).trim());
	// Two people delete their accounts after the dump.
	for (const id of deleted) {
		const email = personEmail(Number(id.slice(4)));
		run(
			'docker',
			[
				'compose',
				'exec',
				'-T',
				'app',
				'node',
				'scripts/delete-account.ts',
				'--email',
				email,
				'--delete'
			],
			120_000
		);
	}

	const started = performance.now();
	run('sh', ['-c', RUNBOOK.stop], 120_000);
	run('sh', ['-c', RUNBOOK.keepHashes], 120_000);
	run('sh', ['-c', RUNBOOK.restore[0]], 120_000);
	const restoreStarted = performance.now();
	run('sh', ['-c', RUNBOOK.restore[1]], 600_000);
	const restoreSeconds = seconds(restoreStarted);
	const checked = run('sh', ['-c', RUNBOOK.check], 120_000);
	expect(checked).toContain('people');
	// The restored database holds what the live one held at the dump.
	expect(psql(checksumSql(), 'notebook_restore')).toBe(before);
	run('sh', ['-c', RUNBOOK.switch], 120_000);
	run('sh', ['-c', RUNBOOK.redelete[0]], 120_000);
	expect(run('sh', ['-c', RUNBOOK.redelete[1]], 120_000)).toContain('2 account(s) to delete again');
	expect(run('sh', ['-c', RUNBOOK.redelete[2]], 120_000)).toContain('Deleted 2 account(s) again.');
	run('sh', ['-c', RUNBOOK.start], 300_000);
	await expect
		.poll(() => status(`${publicURL}/healthz`), { timeout: 180_000, intervals: [1000] })
		.toBe(200);
	const runbookSeconds = seconds(started);
	const textMegabytes = psql(
		`select round(sum(octet_length(content)) / 1048576.0) from note where owner_id like 'gen-%' union all select round(sum(octet_length(v.content)) / 1048576.0) from note_version v join note n on n.id = v.note_id where n.owner_id like 'gen-%'`
	)
		.trim()
		.split('\n');
	console.log(
		`restore of ${PEOPLE} people, ${PEOPLE * NOTES_PER_PERSON} notes (${textMegabytes[0]} MB) and their versions (${textMegabytes[1]} MB): dump ${Math.round(dumpBytes / 1024 / 1024)} MB, pg_restore ${restoreSeconds} s, runbook from stop to healthy ${runbookSeconds} s`
	);

	// Everything else is as it was at the dump, and the accounts deleted after it are gone again.
	expect(psql(checksumSql(deleted))).toBe(beforeWithoutDeleted);
	expect(psql(`select count(*) from "user" where id in ('gen-3', 'gen-5')`).trim()).toBe('0');

	// The app serves the restored data: a person signs in and reads a note.
	await page.goto(`${publicURL}/login`);
	await page.getByLabel('Your email').fill(personEmail(7));
	await page.getByRole('button', { name: 'Send me a code' }).click();
	await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
	await expect.poll(() => lastEmailTo(personEmail(7))).toBeTruthy();
	const code = /^(\d{6})$/m.exec(lastEmailTo(personEmail(7))!)?.[1];
	expect(code, 'the sign-in code is in the email').toBeTruthy();
	await page.getByLabel('Code from the email').fill(code!);
	await page.getByTestId('sign-in-code-submit').click();
	await expect(page).toHaveURL(new RegExp(`${publicURL}/notes`));
	await page.goto(`${publicURL}/notes/Note%201.md`);
	await expect(page.getByRole('heading', { name: 'Note 1 of person 7' }).first()).toBeVisible();
	// A person whose account was deleted again gets no sign-in email.
	const refusals = () =>
		appLog().split('sign-in email not sent: sign-ups are by invitation').length;
	const refusedBefore = refusals();
	await page.context().clearCookies();
	await page.goto(`${publicURL}/login`);
	await page.getByLabel('Your email').fill(personEmail(3));
	await page.getByRole('button', { name: 'Send me a code' }).click();
	await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
	await expect.poll(refusals).toBe(refusedBefore + 1);

	for (const command of RUNBOOK.cleanUp) run('sh', ['-c', command], 120_000);
});
