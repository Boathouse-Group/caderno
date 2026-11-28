import { describe, expect, it } from 'vitest';
import { isGithubUrl } from './source-link';

describe('isGithubUrl', () => {
	it('is true for an address on github.com', () => {
		expect(isGithubUrl('https://github.com/Boathouse-Group/caderno')).toBe(true);
		expect(isGithubUrl('https://GITHUB.com/Boathouse-Group/caderno')).toBe(true);
		expect(isGithubUrl('http://github.com/o/r')).toBe(true);
	});

	it('is false for any other host, however GitHub-like', () => {
		expect(isGithubUrl('https://gitlab.com/o/r')).toBe(false);
		expect(isGithubUrl('https://git.example.org/o/caderno')).toBe(false);
		expect(isGithubUrl('https://github.com.example.org/o/r')).toBe(false);
		expect(isGithubUrl('https://example.org/github.com')).toBe(false);
		expect(isGithubUrl('https://gist.github.com/o/r')).toBe(false);
	});

	it('is false for what is not an address', () => {
		expect(isGithubUrl('')).toBe(false);
		expect(isGithubUrl('github.com/o/r')).toBe(false);
	});
});
