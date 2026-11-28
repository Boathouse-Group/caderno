/**
 * The address of one of the page's actions that keeps the page's query (the search, the open
 * account, the log page): a submission lands back on this same page, with scripts and without.
 */
export function actionOn(url: { search: string }, name: string): string {
	const kept = [...new URLSearchParams(url.search)].filter(([key]) => !key.startsWith('/'));
	const query = new URLSearchParams(kept).toString();
	return `?${query ? `${query}&` : ''}/${name}`;
}
