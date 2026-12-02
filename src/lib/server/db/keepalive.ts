/**
 * Session parameters (`connection` option of postgres.js) for a connection that holds an
 * advisory lock: the server probes an idle peer after 30 s and drops it after three probes 10 s
 * apart, so a process that died without closing its connection frees its locks within about a
 * minute instead of after the operating system's default of hours.
 */
export const KEEPALIVE_PARAMETERS = {
	tcp_keepalives_idle: 30,
	tcp_keepalives_interval: 10,
	tcp_keepalives_count: 3
} as const;
