/** Whether the repository's address is on GitHub, which decides the mark and the name of its link. */
export function isGithubUrl(url: string): boolean {
	try {
		return new URL(url).hostname === 'github.com';
	} catch {
		return false;
	}
}
