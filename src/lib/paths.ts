/**
 * Paths that other systems depend on (OAuth configuration, MCP clients, emails).
 * Links inside the app use `resolve()` from `$app/paths`, which is typed.
 */
export const appPaths = {
	login: '/login',
	connect: '/connect',
	mcp: '/mcp',
	notes: '/notes'
} as const;
