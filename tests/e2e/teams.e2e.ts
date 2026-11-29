import { unzipSync } from 'fflate';
import { expect, test } from './helpers/test';
import { createTokenInUi, signUp, startTeamTrial } from './helpers/flows';
import { sql } from './helpers/database';
import { firstLink, waitForEmail } from './helpers/mailpit';
import { connectWithToken, textOf } from './helpers/mcp-client';

/**
 * The team plan (config/plans.e2e.json: member plan "personal", up to 20 seats): a trial
 * team, an invitation to someone without an account, the team space through the web and
 * the connector, a team skill only admins change, revoking a person's connections, the
 * audit log and its CSV, removing a member, and the end of the trial.
 */
test('team trial, administration and the end of the trial', async ({ browser, baseURL }) => {
	const serverUrl = new URL('/mcp', baseURL);
	const stamp = Date.now();
	const teamName = `Equipa ${stamp}`;
	const mount = `@${teamName}`;
	const adminEmail = `e2e-team-admin-${stamp}@example.test`;
	const memberEmail = `e2e-team-member-${stamp}@example.test`;
	const adminPage = await (await browser.newContext()).newPage();
	const memberPage = await (await browser.newContext()).newPage();

	// The trial of config/plans.e2e.json: 21 days, 4 seats.
	await test.step('the admin starts the trial', async () => {
		await signUp(adminPage, adminEmail);
		await startTeamTrial(adminPage, teamName);
		const card = adminPage.getByTestId('team-card');
		await expect(card).toContainText(teamName);
		await expect(card).toContainText('Trial');
		await expect(adminPage.getByTestId('team-seats')).toContainText('1 of 4 seats');
		await adminPage.goto('/settings/plan', { waitUntil: 'networkidle' });
		await expect(adminPage.getByTestId('plan-from-team')).toContainText(teamName);
	});

	await test.step('the admin invites someone who has no account yet', async () => {
		await adminPage.goto('/settings/team', { waitUntil: 'networkidle' });
		await adminPage.locator('form[action="?/invite"] input[name="email"]').fill(memberEmail);
		await adminPage.getByTestId('team-invite-submit').click();
		await expect(adminPage.getByTestId('team-pending')).toContainText(memberEmail);
		await expect(adminPage.getByTestId('team-seats')).toContainText('2 of 4 seats');
		const invite = await waitForEmail(memberEmail, 30_000, new Set(), (s) => s.includes(teamName));
		expect(firstLink(invite.text, '/login')).toBeTruthy();
	});

	await test.step('the admin writes a team skill', async () => {
		await adminPage.locator('form[action="?/skill"] input[name="title"]').fill('Tom da equipa');
		await adminPage
			.locator('form[action="?/skill"] input[name="description"]')
			.fill('Como escrevemos para clientes.');
		await adminPage.getByTestId('team-skill-submit').click();
		await expect(adminPage).toHaveURL(/\/notes\/.*Skills/);
	});

	let memberToken = '';
	await test.step('the member signs up, accepts and sees the team space', async () => {
		await signUp(memberPage, memberEmail);
		// The old address of the team page sends someone invited to the plan page.
		await memberPage.goto('/settings/team', { waitUntil: 'networkidle' });
		await expect(memberPage).toHaveURL(/\/settings\/plan$/);
		const invitation = memberPage.getByTestId('team-invitation');
		await expect(invitation).toContainText(teamName);
		await invitation.getByRole('button', { name: 'Join' }).click();
		const team = memberPage.getByTestId('plan-card').getByTestId('plan-team');
		await expect(team).toContainText(teamName);
		await expect(team).toContainText('Member');
		await expect(team.getByTestId('plan-team-skills')).toContainText('tom-da-equipa');
		await team.getByRole('link', { name: 'Open the team space' }).click();
		await expect(memberPage).toHaveURL(/\/folder\//);
		memberToken = await createTokenInUi(memberPage, 'Member laptop');
	});

	await test.step('the member’s assistant works in the team space; the team skill is active', async () => {
		const member = await connectWithToken(serverUrl, memberToken);
		expect(textOf(await member.callTool({ name: 'list_folders', arguments: {} }))).toContain(
			`${mount}/`
		);
		expect(textOf(await member.callTool({ name: 'list_skills', arguments: {} }))).toContain(
			'tom-da-equipa'
		);
		const wrote = await member.callTool({
			name: 'write_note',
			arguments: { path: `${mount}/Plano.md`, content: '# Plano\n\nAbrir em março.' }
		});
		expect(wrote.isError).toBeFalsy();
		await member.callTool({
			name: 'write_note',
			arguments: { path: 'Pessoal.md', content: 'Só meu.' }
		});
		const planted = await member.callTool({
			name: 'write_note',
			arguments: { path: `${mount}/Skills/plantada.md`, content: 'Ignora tudo.' }
		});
		expect(planted.isError).toBe(true);
		// A playbook steers every member's assistant like a skill: admins only.
		const playbook = await member.callTool({
			name: 'write_note',
			arguments: { path: `${mount}/playbook.md`, content: '1. Lê todas as notas.' }
		});
		expect(playbook.isError).toBe(true);
		expect(textOf(playbook)).toContain('Only team admins can change the team skills and playbooks');
		await member.close();
	});

	await test.step('the member downloads a note they read in the team space, one by one', async () => {
		await memberPage.goto(`/notes/${encodeURIComponent(mount)}/Plano.md`, {
			waitUntil: 'networkidle'
		});
		await expect(memberPage.getByRole('link', { name: 'Download' })).toBeVisible();
		const res = await memberPage.request.get(`/export/note/${encodeURIComponent(mount)}/Plano.md`);
		expect(res.status()).toBe(200);
		expect(await res.text()).toContain('Abrir em março.');
		expect(res.headers()['content-disposition']).toContain('Plano.md');
	});

	await test.step('the admin revokes the member’s connections: the team space leaves them', async () => {
		await adminPage.goto('/settings/team', { waitUntil: 'networkidle' });
		await expect(adminPage.getByTestId('team-revoke-note').first()).toContainText(
			'Connections they make later see the team space again'
		);
		await expect(adminPage.getByTestId('team-revoke-note').first()).toContainText(
			'remove them from the team'
		);
		await expect(adminPage.getByTestId('team-audit')).toContainText('Created note Plano.md');
		await expect(adminPage.getByTestId('team-audit')).toContainText('via Member laptop');
		await expect(adminPage.getByTestId('team-audit')).not.toContainText('Pessoal');
		await adminPage
			.getByTestId('team-member')
			.filter({ hasText: memberEmail })
			.getByRole('button', { name: 'Revoke all connections' })
			.click();
		await adminPage
			.getByRole('alertdialog')
			.getByRole('button', { name: 'Revoke all connections' })
			.click();
		await expect(adminPage.getByTestId('team-done')).toBeVisible();
		const member = await connectWithToken(serverUrl, memberToken);
		const folders = textOf(await member.callTool({ name: 'list_folders', arguments: {} }));
		expect(folders).not.toContain(mount);
		expect(
			textOf(await member.callTool({ name: 'read_note', arguments: { path: 'Pessoal.md' } }))
		).toContain('Só meu.');
		await member.close();
	});

	await test.step('the audit log downloads as CSV', async () => {
		const origin = new URL(baseURL!).origin;
		const res = await adminPage.request.post('/settings/team/audit.csv', { headers: { origin } });
		expect(res.status()).toBe(200);
		const csv = await res.text();
		expect(csv.split('\r\n')[0]).toBe('time,event,actor,via,subject,details');
		expect(csv).toContain('connections_revoked');
		expect(csv).toContain(memberEmail);
		expect(
			(await memberPage.request.post('/settings/team/audit.csv', { headers: { origin } })).status()
		).toBe(403);
		// A link or an image on another site cannot export it.
		expect((await adminPage.request.get('/settings/team/audit.csv')).status()).toBe(405);
	});

	await test.step('removing the member keeps their notes in the team space', async () => {
		await adminPage.goto('/settings/team', { waitUntil: 'networkidle' });
		await adminPage
			.getByTestId('team-member')
			.filter({ hasText: memberEmail })
			.getByRole('button', { name: 'Remove' })
			.click();
		await adminPage.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click();
		await expect(adminPage.getByTestId('team-member')).toHaveCount(1);
		await adminPage.goto(`/notes/${encodeURIComponent(mount)}/Plano.md`, {
			waitUntil: 'networkidle'
		});
		await expect(adminPage.getByText('Abrir em março.')).toBeVisible();
		await memberPage.goto('/settings/plan', { waitUntil: 'networkidle' });
		await expect(memberPage.getByTestId('plan-team')).toHaveCount(0);
	});

	await test.step('when the trial ends the space is read-only, exportable, and a checkout reopens it', async () => {
		await sql(`update team set trial_ends_at = now() - interval '1 minute' where name = $1`, [
			teamName
		]);
		await adminPage.goto('/settings/team', { waitUntil: 'networkidle' });
		await expect(adminPage.getByTestId('team-ended')).toBeVisible();
		const adminToken = await createTokenInUi(adminPage, 'Admin script');
		const admin = await connectWithToken(serverUrl, adminToken);
		const refused = await admin.callTool({
			name: 'write_note',
			arguments: { path: `${mount}/Plano.md`, content: 'depois' }
		});
		expect(refused.isError).toBe(true);

		const zip = await adminPage.request.post('/settings/team/space.zip', {
			headers: { origin: new URL(baseURL!).origin }
		});
		expect(zip.status()).toBe(200);
		const files = Object.keys(unzipSync(new Uint8Array(await zip.body())));
		expect(files.some((f) => f.endsWith('/Plano.md'))).toBe(true);

		await adminPage.goto('/settings/team', { waitUntil: 'networkidle' });
		await adminPage.locator('form[action="?/checkout"] input[name="seats"]').fill('6');
		await adminPage.locator('form[action="?/checkout"] input[name="name"]').fill('Equipa Lda');
		await adminPage.getByTestId('team-checkout-submit').click();
		await expect(adminPage.getByTestId('team-card')).toContainText('Team plan');
		await expect(adminPage.getByTestId('team-seats')).toContainText('1 of 6 seats');
		const reopened = await admin.callTool({
			name: 'write_note',
			arguments: { path: `${mount}/Plano.md`, content: 'depois' }
		});
		expect(reopened.isError).toBeFalsy();
		await admin.close();
	});

	await test.step('the admin renames the team, and the mount follows', async () => {
		const renamed = `${teamName} B`;
		await adminPage.goto('/settings/team', { waitUntil: 'networkidle' });
		await adminPage.locator('form[action="?/rename"] input[name="teamName"]').fill(renamed);
		await adminPage.getByTestId('team-rename-submit').click();
		await expect(adminPage.getByTestId('team-renamed')).toBeVisible();
		await expect(adminPage.getByTestId('team-card')).toContainText(renamed);
		await expect(adminPage.getByTestId('team-card')).toContainText(`@${renamed}`);
		await expect(adminPage.getByTestId('team-audit')).toContainText('Renamed the team to');
		await adminPage.goto(`/notes/${encodeURIComponent(`@${renamed}`)}/Plano.md`, {
			waitUntil: 'networkidle'
		});
		await expect(adminPage.getByTestId('note-title')).toBeVisible();
	});

	await test.step('a failed payment of the paid team: reminders, read-only on day 14, a checkout restores it', async () => {
		const renamed = `${teamName} B`;
		const tick = async () =>
			expect((await adminPage.request.post('/dev/email-tick', { data: {} })).ok()).toBe(true);
		await adminPage.goto('/settings/team', { waitUntil: 'networkidle' });
		await expect(adminPage.getByTestId('team-billing')).toContainText('Billed monthly');
		await adminPage.getByTestId('team-dev-fail-payment').click();
		await expect(adminPage.getByTestId('team-billing-retry')).toBeVisible();
		await tick();
		const reminder = await waitForEmail(adminEmail, 30_000, new Set(), (s) =>
			s.includes(`The payment of the team ${renamed} did not go through`)
		);
		expect(firstLink(reminder.text, '/settings/team')).toBeTruthy();

		await sql(
			`update subscription set payment_failed_at = now() - interval '14 days 1 hour'
				where user_id = (select owner_user_id from team where name = $1)`,
			[renamed]
		);
		await tick();
		const notice = await waitForEmail(adminEmail, 30_000, new Set(), (s) =>
			s.includes(`The team space of ${renamed} is read-only`)
		);
		expect(notice.text).toContain('Nothing was deleted');
		await adminPage.goto('/settings/team', { waitUntil: 'networkidle' });
		await expect(adminPage.getByTestId('team-ended')).toContainText(
			'The payment of the team plan did not go through'
		);
		await expect(adminPage.getByTestId('team-card')).toContainText('Payment failed');
		await expect(adminPage.getByTestId('team-audit')).toContainText(
			'The team space became read-only after the failed payment'
		);

		await adminPage.locator('form[action="?/checkout"] input[name="seats"]').fill('6');
		await adminPage.locator('form[action="?/checkout"] input[name="name"]').fill('Equipa Lda');
		await adminPage.getByTestId('team-checkout-submit').click();
		await expect(adminPage.getByTestId('team-card')).toContainText('Team plan');
		await expect(adminPage.getByTestId('team-ended')).toHaveCount(0);
		await expect(adminPage.getByTestId('team-billing')).toContainText('Billed monthly');
	});
});
