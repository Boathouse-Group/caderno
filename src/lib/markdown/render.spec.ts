import { describe, expect, it } from 'vitest';
import { renderNote } from './render';

const options = { resolveLink: () => null, imageLabel: 'External image not shown' };

describe('images in notes', () => {
	it('become a placeholder with their alt text, never an image that loads', () => {
		const html = renderNote(
			'![Floor plan](https://tracker.example/pixel.png?reader=1) and ![](//cdn.example/a.png)\n\n![ref][x]\n\n[x]: https://tracker.example/b.png',
			options
		);
		expect(html).not.toContain('<img');
		expect(html).not.toContain('src=');
		expect(html).toContain(
			'<span class="image-placeholder" title="External image not shown">External image not shown: Floor plan</span>'
		);
		expect(html).toContain('>External image not shown</span>');
		expect(html).toContain('External image not shown: ref');
	});

	it('get a discreet link that opens an http(s) image in a new tab, without a referrer', () => {
		const html = renderNote(
			'![Floor plan](https://tracker.example/pixel.png?reader=1)\n\n![ref][x]\n\n[x]: http://cdn.example/b.png',
			{ ...options, imageLinkLabel: (host) => `Open image from ${host}`, newTabLabel: '(new tab)' }
		);
		expect(html).toContain(
			'<a href="https://tracker.example/pixel.png?reader=1" class="image-link" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">Open image from tracker.example<span class="sr-only"> (new tab)</span></a>'
		);
		expect(html).toContain('href="http://cdn.example/b.png"');
		expect(html).toContain('Open image from cdn.example');
	});

	it('get no link for an address that is not absolute http(s)', () => {
		for (const src of [
			'//cdn.example/a.png',
			'javascript:alert(1)',
			'data:image/png;base64,AAAA',
			'file:///etc/passwd',
			'img/local.png',
			''
		]) {
			const html = renderNote(`![x](${src})`, options);
			expect(html, src).not.toContain('<a');
			expect(html, src).toContain('image-placeholder');
		}
	});

	it('keep markdown links from opening new tabs or dropping the referrer on their own', () => {
		const html = renderNote('[site](https://example.com)', options);
		expect(html).toBe('<p><a href="https://example.com">site</a></p>');
	});

	it('stay as images where asked (emails the company writes)', () => {
		const html = renderNote('![Logo](https://example.com/logo.png)', {
			resolveLink: () => null,
			images: 'keep'
		});
		expect(html).toContain('<img src="https://example.com/logo.png" alt="Logo">');
	});
});

describe('task lists', () => {
	it('label each checkbox with its item, up to a nested list', () => {
		const html = renderNote('- [x] Pay the **water**\n  - detail\n- [ ] Call', options);
		expect(html).toContain(
			'<li class="task-list-item"><label><input type="checkbox" checked disabled> Pay the <strong>water</strong>\n</label><ul>'
		);
		expect(html).toContain(
			'<li class="task-list-item"><label><input type="checkbox" disabled> Call</label></li>'
		);
	});

	it('label the checkbox of a loose list inside its paragraph', () => {
		const html = renderNote('- [ ] One\n\n- [x] Two', options);
		expect(html).toContain('<p><label><input type="checkbox" disabled> One</label></p>');
	});

	it('leave lists without tasks as they are', () => {
		expect(renderNote('- One\n- Two', options)).toBe('<ul>\n<li>One</li>\n<li>Two</li>\n</ul>');
	});
});

describe('tables', () => {
	it('sit in their own scroll box, each one', () => {
		const html = renderNote(
			'| A | B |\n| --- | --- |\n| 1 | 2 |\n\nText.\n\n| C |\n| --- |\n| 3 |',
			options
		);
		expect(html.match(/<div class="table-scroll"><table>/g)).toHaveLength(2);
		expect(html.match(/<\/table><\/div>/g)).toHaveLength(2);
		expect(html).toContain('<p>Text.</p>');
	});

	it('cannot get the scroll box class from markdown', () => {
		const html = renderNote('<div class="table-scroll">x</div>', options);
		expect(html).not.toContain('table-scroll');
	});
});
