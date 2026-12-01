import { expect, test } from './helpers/test';
import { sql } from './helpers/database';
import { signIn } from './helpers/flows';
import { testProvider } from './helpers/test-provider';

/**
 * The team plan with its checkout off (config/plans.e2e-providers.json, project `providers`):
 * the homepage's team line offers no trial, the pricing page and /equipas show the team plan
 * with nothing to start and lead to the business contact, the plan page offers no team, and the server refuses a trial and a
 * purchase posted straight to the plan page's actions.
 */

async function teamsOf(email: string): Promise<number> {
	const [row] = await sql<{ n: number }>(
		`select count(*)::int as n from team_member m join "user" u on u.id = m.user_id
		where u.email = $1`,
		[email]
	);
	return row.n;
}

test('the homepage, the pricing page and the teams page offer no trial, and lead to the business contact', async ({
	page
}) => {
	await page.goto('/', { waitUntil: 'networkidle' });
	const homeTeam = page
		.getByTestId('home-plan')
		.filter({ has: page.getByRole('heading', { name: 'Team', exact: true }) });
	await expect(homeTeam).toContainText(
		'A team space, shared skills and one place to manage it all.'
	);
	await expect(homeTeam).not.toContainText('try it free');

	await page.goto('/precos', { waitUntil: 'networkidle' });
	const team = page.getByTestId('pricing-team');
	await expect(team.getByRole('heading', { level: 3 })).toHaveText('Team');
	await expect(team).toContainText('For teams of 3 people or more.');
	await expect(page.getByTestId('pricing-team-trial-terms')).toHaveCount(0);
	await expect(page.getByTestId('pricing-team-trial')).toHaveCount(0);
	await expect(page.getByTestId('pricing-team-contact')).toHaveText('Talk to us');
	await expect(page.getByTestId('pricing-team-contact')).toHaveAttribute(
		'href',
		'/empresas#contact'
	);
	await page.getByTestId('pricing-team-contact').click();
	await expect(page).toHaveURL(/\/empresas#contact$/);

	await page.goto('/equipas', { waitUntil: 'networkidle' });
	await expect(page.getByTestId('teams-trial-terms')).toHaveCount(0);
	await expect(page.getByRole('link', { name: 'Try it free' })).toHaveCount(0);
	await expect(page.getByRole('link', { name: 'Talk to us' }).first()).toHaveAttribute(
		'href',
		'/empresas#contact'
	);
	await expect(page.getByRole('link', { name: 'See plans and prices' })).toHaveAttribute(
		'href',
		'/precos'
	);
});

test('the plan page offers no team, and the server refuses a trial or a purchase', async ({
	page,
	baseURL
}) => {
	const email = `e2e-no-team-checkout-${Date.now()}@${testProvider.allowedDomain}`;
	await signIn(page, email);

	await page.goto('/settings/plan', { waitUntil: 'networkidle' });
	await expect(page.getByTestId('plan-card')).toBeVisible();
	await expect(page.getByTestId('plan-offer-personal')).toBeVisible();
	await expect(page.getByTestId('plan-offer-team')).toHaveCount(0);
	await expect(page.getByTestId('open-team-offer')).toHaveCount(0);

	// The address the pricing page's trial used to open lands on the plan page, with no offer.
	await page.goto('/settings/team', { waitUntil: 'networkidle' });
	await expect(page).toHaveURL(/\/settings\/plan\?team$/);
	await expect(page.getByTestId('plan-offer-team')).toHaveCount(0);
	await expect(page.getByTestId('team-offer-trial')).toHaveCount(0);

	// A form posted without the page: refused, and no team exists.
	const headers = { origin: baseURL! };
	const trial = await page.request.post('/settings/plan?team&/teamTrial', {
		form: { teamName: 'Equipa recusada' },
		headers
	});
	expect(trial.status()).toBe(400);
	const purchase = await page.request.post('/settings/plan?team&/teamCheckout', {
		form: {
			teamName: 'Equipa recusada',
			seats: '3',
			interval: 'month',
			name: 'Ana',
			country: 'PT',
			vatNumber: ''
		},
		headers
	});
	expect(purchase.status()).toBe(400);
	expect(await teamsOf(email)).toBe(0);
	const [trials] = await sql<{ n: number }>(
		`select count(*)::int as n from team_trial t join "user" u on u.id = t.user_id
		where u.email = $1`,
		[email]
	);
	expect(trials.n).toBe(0);
});
