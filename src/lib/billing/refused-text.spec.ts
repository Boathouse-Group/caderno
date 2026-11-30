import { describe, expect, it } from 'vitest';
import { m } from '#lib/paraglide/messages.js';

describe('the text of a refunded checkout', () => {
	it('says only that the payment could not be applied, whatever the cause', () => {
		expect(m.plan_checkout_refused({}, { locale: 'en' })).toBe(
			'We could not apply this payment, so we refunded it.'
		);
		expect(m.plan_checkout_refused({}, { locale: 'pt-pt' })).toBe(
			'Não conseguimos aplicar este pagamento, por isso devolvemo-lo.'
		);
	});
});
