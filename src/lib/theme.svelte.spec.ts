import { describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import { createConfirm } from '@ui-sdk/svelte/alert-dialog';
import '../routes/layout.css';
import type { Question } from './confirm.ts';
import ButtonHarness from './button-harness.test.svelte';
import Harness from './confirm-harness.test.svelte';
import FieldHarness from './field-harness.test.svelte';

async function open() {
	const ask = createConfirm<Question>();
	await render(Harness, { ask });
	void ask({
		title: 'Delete for good?',
		description: 'The note "Plan" and its history are gone for good.',
		action: 'Delete for good',
		danger: true
	});
	const dialog = page.getByRole('alertdialog');
	await expect.element(dialog).toBeVisible();
	return dialog.element();
}

/** WCAG 2.x contrast ratio of two `rgb(...)` colours. */
function contrast(a: string, b: string) {
	const luminance = (rgb: string) => {
		const [r, g, b] = (rgb.match(/\d+/g) ?? []).slice(0, 3).map((v) => {
			const c = Number(v) / 255;
			return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
		});
		return 0.2126 * r + 0.7152 * g + 0.0722 * b;
	};
	const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (hi + 0.05) / (lo + 0.05);
}

describe('theme.css', () => {
	it('outlines text fields, text areas and native selects at 3:1 against the page', async () => {
		await page.viewport(390, 800);
		await render(FieldHarness);
		for (const field of [
			page.getByRole('textbox', { name: 'Email' }),
			page.getByRole('textbox', { name: 'Message' }),
			page.getByRole('combobox', { name: 'Folder' })
		]) {
			const style = getComputedStyle(field.element());
			expect(style.borderTopWidth).toBe('1px');
			expect(contrast(style.borderTopColor, 'rgb(255, 255, 255)')).toBeGreaterThanOrEqual(3);
			expect(style.fontSize).toBe('16px');
			expect(field.element().getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
		}
	});

	it('names and describes the controls of a ui-sdk Field and FieldSet', async () => {
		await render(FieldHarness);
		const email = page.getByRole('textbox', { name: 'Email' });
		await expect.element(email).toHaveAccessibleDescription('We send a link.');
		const name = page.getByRole('textbox', { name: 'Name' });
		await expect.element(name).toHaveAttribute('aria-invalid', 'true');
		await expect.element(name).toHaveAccessibleDescription('Give it a name.');
		const error = getComputedStyle(page.getByText('Give it a name.').element());
		expect(error.color).toBe('rgb(180, 35, 24)');
		const label = getComputedStyle(page.getByText('Email', { exact: true }).element());
		expect(label.fontWeight).toBe('600');
		const group = page.getByRole('group', { name: 'Access' });
		await expect.element(group).toHaveAccessibleDescription('Pick one.');
		// Every reference points at an element on the page.
		for (const el of document.querySelectorAll('[aria-describedby], [aria-labelledby]')) {
			const ids = `${el.getAttribute('aria-describedby') ?? ''} ${el.getAttribute('aria-labelledby') ?? ''}`;
			for (const id of ids.split(/\s+/).filter(Boolean)) {
				expect(document.getElementById(id), id).not.toBeNull();
			}
		}
	});

	it('draws the dialog over the reset ui-sdk adds at runtime, whatever its place in the page', async () => {
		const content = await open();
		// The library's own <style> sets padding 0, no border and no background on popovers.
		expect(document.querySelector('style[id^="ui-sdk-"]')).not.toBeNull();
		const style = getComputedStyle(content);
		expect(style.display).toBe('flex');
		expect(style.borderTopWidth).toBe('1px');
		expect(style.borderTopColor).toBe('rgb(213, 216, 223)');
		expect(style.borderTopLeftRadius).toBe('10px');
		expect(style.backgroundColor).toBe('rgb(255, 255, 255)');
		expect(parseFloat(style.paddingTop)).toBeGreaterThanOrEqual(24);
		// The soft card shadow, never a hard offset one.
		expect(style.boxShadow).toContain('0px 6px 16px');
	});

	it('dims the page behind the dialog', async () => {
		await open();
		const backdrop = document.querySelector<HTMLElement>('[data-slot="alert-dialog-backdrop"]')!;
		const style = getComputedStyle(backdrop);
		expect(style.position).toBe('fixed');
		expect(style.backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
	});

	it('gives the answers 8 px buttons with 14 px text and no shadow', async () => {
		const content = await open();
		const answers = content.querySelectorAll<HTMLElement>('[data-slot="alert-dialog-close"]');
		expect(answers).toHaveLength(2);
		for (const button of answers) {
			const box = button.getBoundingClientRect();
			expect(box.height).toBeGreaterThanOrEqual(40);
			expect(box.width).toBeGreaterThanOrEqual(44);
			const style = getComputedStyle(button);
			expect(style.borderTopLeftRadius).toBe('8px');
			expect(style.borderTopWidth).toBe('1px');
			expect(style.fontSize).toBe('14px');
			expect(style.boxShadow).toBe('none');
		}
	});

	it('draws the agreeing answer of a destructive question in red with white text', async () => {
		const content = await open();
		const agree = content.querySelectorAll<HTMLElement>('[data-slot="alert-dialog-close"]')[1];
		const style = getComputedStyle(agree);
		expect(style.backgroundColor).toBe('rgb(180, 35, 24)');
		expect(style.color).toBe('rgb(255, 255, 255)');
	});

	it('is at least 44 px tall on a phone', async () => {
		await page.viewport(390, 800);
		const content = await open();
		for (const button of content.querySelectorAll<HTMLElement>(
			'[data-slot="alert-dialog-close"]'
		)) {
			expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
		}
	});

	it('draws each ui-sdk Button variant, links included, 44 px tall on a phone', async () => {
		await page.viewport(390, 800);
		await render(ButtonHarness);
		const looks: Record<string, [string, string]> = {
			Primary: ['rgb(137, 205, 252)', 'rgb(26, 29, 36)'],
			Secondary: ['rgb(255, 255, 255)', 'rgb(26, 29, 36)'],
			Navy: ['rgb(18, 62, 134)', 'rgb(255, 255, 255)'],
			Sun: ['rgb(247, 205, 58)', 'rgb(26, 29, 36)'],
			Danger: ['rgb(180, 35, 24)', 'rgb(255, 255, 255)']
		};
		for (const [name, [background, text]] of Object.entries(looks)) {
			const button = page.getByRole('button', { name }).element();
			const style = getComputedStyle(button);
			expect(style.backgroundColor, name).toBe(background);
			expect(style.color, name).toBe(text);
			expect(style.fontSize, name).toBe('14px');
			expect(button.getBoundingClientRect().height, name).toBeGreaterThanOrEqual(44);
		}
		const small = page.getByRole('button', { name: 'Small' }).element();
		expect(small.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
		const link = page.getByRole('link', { name: 'Open your notes' });
		await expect.element(link).toHaveAttribute('href', '#notes');
		// The Button's props carry type="button", which a link must not keep.
		await expect.element(link).not.toHaveAttribute('type');
		const style = getComputedStyle(link.element());
		expect(style.backgroundColor).toBe('rgb(137, 205, 252)');
		expect(style.textDecorationLine).toBe('none');
		expect(link.element().getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
	});

	it('rings a native radio with the theme ring on keyboard focus, white on navy', async () => {
		await render(FieldHarness);
		const radio = page.getByRole('radio', { name: 'Read' }).element() as HTMLInputElement;
		radio.focus();
		expect(radio.matches(':focus-visible')).toBe(true);
		let style = getComputedStyle(radio);
		expect(style.outlineStyle).toBe('solid');
		expect(style.outlineWidth).toBe('2px');
		expect(style.outlineColor).toBe('rgb(18, 62, 134)');
		expect(style.boxShadow).toBe('none');
		radio.closest('fieldset')!.style.setProperty('--focus-ring', '2px solid #ffffff');
		style = getComputedStyle(radio);
		expect(style.outlineColor).toBe('rgb(255, 255, 255)');
	});

	it('keeps the ui-sdk Button from submitting a form by default', async () => {
		await render(ButtonHarness);
		await expect
			.element(page.getByRole('button', { name: 'Primary' }))
			.toHaveAttribute('type', 'button');
	});
});
