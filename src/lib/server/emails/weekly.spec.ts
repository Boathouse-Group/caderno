import { beforeEach, describe, expect, it } from 'vitest';
import { sentMails } from '../../../../tests/setup/mail';
import { createUser } from '../../../../tests/helpers/users';
import { createConnection, createFolder, createNote } from '../../../../tests/helpers/notebook';
import { nextWeeklySlot } from './schedule';
import { setMarketingConsent } from './send';
import { runWeeklySummary } from './weekly';

const DAY = 24 * 3600 * 1000;
const mailsTo = (userId: string) => sentMails.filter((m) => m.to === `${userId}@example.test`);

describe('weekly summary (flow B)', () => {
	// The next Monday 08:30 in Lisbon, a minute after it; the week it covers ends there.
	const slot = nextWeeklySlot(new Date());
	const monday = new Date(slot.at.getTime() + 60_000);
	const inWeek = new Date(slot.at.getTime() - 2 * DAY);

	beforeEach(() => {
		sentMails.length = 0;
	});

	it('sums up the assistant’s week, with three notes to pick up and no task count', async () => {
		const userId = await createUser();
		await setMarketingConsent(userId, true);
		const assistant = await createConnection(userId);
		const earlier = new Date(slot.at.getTime() - 10 * DAY);
		await createNote(userId, 'Projetos/Plano.md', '# Plano\n- [ ] pedir orçamento\n- [x] visitar', [
			{ kind: 'create', at: inWeek, connectionId: assistant }
		]);
		await createNote(userId, 'Ideias.md', '- [ ] escrever', [
			{ kind: 'create', at: earlier, connectionId: assistant },
			{ kind: 'update', at: inWeek, connectionId: assistant }
		]);
		// Changes the person made on the site, and notes in a private folder, are not listed.
		await createNote(userId, 'Diário.md', 'x', [{ kind: 'update', at: inWeek }]);
		await createFolder(userId, 'Pessoal', true);
		await createNote(userId, 'Pessoal/Saúde.md', '- [ ] segredo', [
			{ kind: 'create', at: inWeek, connectionId: assistant }
		]);

		expect(await runWeeklySummary(monday)).toBeGreaterThanOrEqual(1);
		const [mail] = mailsTo(userId);
		expect(mail.subject).toBe('A tua semana no caderno');
		expect(mail.text).toContain(
			'Notas que o teu assistente criou esta semana: 1. Notas que editou: 1.'
		);
		expect(mail.text).not.toContain('Tarefas');
		expect(mail.text).toContain('Notas que editou: 1.\nUma frase para colares');
		expect(mail.text).toContain('/notes/Projetos/Plano.md');
		expect(mail.text).toContain('/notes/Ide');
		expect(mail.text).not.toContain('Pessoal');
		expect(mail.text).not.toContain('Di%C3%A1rio');
		expect(mail.text).toContain('/email/unsubscribe/');

		// Once per week.
		await runWeeklySummary(new Date(monday.getTime() + 3600_000));
		expect(mailsTo(userId)).toHaveLength(1);
	});

	it('goes only after a week with assistant activity, and only with consent', async () => {
		const quiet = await createUser();
		await setMarketingConsent(quiet, true);
		await createNote(quiet, 'a.md', 'a', [{ kind: 'create', at: inWeek }]);
		const old = await createUser();
		await setMarketingConsent(old, true);
		await createNote(old, 'a.md', 'a', [
			{
				kind: 'create',
				at: new Date(slot.at.getTime() - 8 * DAY),
				connectionId: await createConnection(old)
			}
		]);
		const noConsent = await createUser();
		await createNote(noConsent, 'a.md', 'a', [
			{ kind: 'create', at: inWeek, connectionId: await createConnection(noConsent) }
		]);
		await runWeeklySummary(monday);
		expect([...mailsTo(quiet), ...mailsTo(old), ...mailsTo(noConsent)]).toHaveLength(0);
	});

	it('for one person, leaves everybody else alone', async () => {
		const [mine, other] = [await createUser(), await createUser()];
		for (const id of [mine, other]) {
			await setMarketingConsent(id, true);
			await createNote(id, 'a.md', 'a', [
				{ kind: 'create', at: inWeek, connectionId: await createConnection(id) }
			]);
		}
		await runWeeklySummary(monday, mine);
		expect(mailsTo(mine)).toHaveLength(1);
		expect(mailsTo(other)).toHaveLength(0);
	});

	it('waits for Monday 08:30 in Lisbon', async () => {
		const userId = await createUser();
		await setMarketingConsent(userId, true);
		await createNote(userId, 'a.md', 'a', [
			{ kind: 'create', at: inWeek, connectionId: await createConnection(userId) }
		]);
		expect(await runWeeklySummary(new Date(slot.at.getTime() - 60_000))).toBe(0);
		expect(await runWeeklySummary(new Date(slot.at.getTime() + 13 * 3600_000))).toBe(0);
		expect(mailsTo(userId)).toHaveLength(0);
	});
});
