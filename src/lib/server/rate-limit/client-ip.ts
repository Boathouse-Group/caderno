import { BlockList, isIP } from 'node:net';

/**
 * The header our request hook sets to the client address it resolved, replacing any value
 * the client sent. Better Auth reads the address from it (rate limits, session records).
 */
export const CLIENT_IP_HEADER = 'x-notebook-client-ip';

/** Addresses as one form: IPv4-mapped IPv6 (`::ffff:1.2.3.4`) becomes IPv4, IPv6 lower case. */
export function normalizeIp(address: string): string {
	const trimmed = address.trim();
	const mapped = trimmed.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
	if (mapped) return mapped[1];
	return trimmed.toLowerCase();
}

/**
 * The address of every request whose connection has none (SvelteKit cannot give it, for
 * example during a dev-server warm-up request). The unspecified address is a valid IP that no
 * real client has, so all such requests share one rate-limit bucket and none is exempt.
 */
export const UNKNOWN_CLIENT_IP = '0.0.0.0';

/**
 * The connection's address from `read` (SvelteKit's `getClientAddress`), or
 * `UNKNOWN_CLIENT_IP` when it throws or gives something that is not an IP address;
 * `onMissing` is told then. Never throws.
 */
export function socketAddress(read: () => string, onMissing?: (err: unknown) => void): string {
	let address: string;
	try {
		address = read();
	} catch (err) {
		onMissing?.(err);
		return UNKNOWN_CLIENT_IP;
	}
	if (typeof address === 'string' && isIP(normalizeIp(address)) !== 0) return address;
	onMissing?.(new Error(`not an IP address: ${JSON.stringify(address)}`));
	return UNKNOWN_CLIENT_IP;
}

/** The trusted proxies as a block list, or null when there are none. Throws on a bad entry. */
export function trustedProxyList(entries: string[]): BlockList | null {
	if (entries.length === 0) return null;
	const list = new BlockList();
	for (const entry of entries) {
		const [address, prefix] = entry.split('/');
		const family = isIP(address);
		if (family === 0) throw new Error(`TRUSTED_PROXIES: "${entry}" is not an IP address`);
		const type = family === 4 ? 'ipv4' : 'ipv6';
		if (prefix === undefined) {
			list.addAddress(address, type);
			continue;
		}
		const bits = Number(prefix);
		if (!Number.isInteger(bits) || bits < 0 || bits > (family === 4 ? 32 : 128)) {
			throw new Error(`TRUSTED_PROXIES: "${entry}" has an invalid prefix length`);
		}
		list.addSubnet(address, bits, type);
	}
	return list;
}

function isTrusted(list: BlockList, address: string): boolean {
	const family = isIP(address);
	return family !== 0 && list.check(address, family === 4 ? 'ipv4' : 'ipv6');
}

/**
 * The client address of a request. The connection's own address counts, unless it is a
 * trusted proxy: then X-Forwarded-For is read from the right, skipping trusted proxies, and
 * the first other address is the client. Addresses a client wrote at the left of the header
 * are never believed, and without trusted proxies the header is ignored.
 */
export function resolveClientIp(
	socketAddress: string,
	forwardedFor: string | null,
	trusted: BlockList | null
): string {
	const socket = normalizeIp(socketAddress);
	if (!trusted || !forwardedFor || !isTrusted(trusted, socket)) return socket;
	const hops = forwardedFor.split(',').map(normalizeIp).filter(Boolean);
	for (let i = hops.length - 1; i >= 0; i--) {
		// A malformed hop ends the chain we can believe: the last proxy is the best we know.
		if (isIP(hops[i]) === 0) return i === hops.length - 1 ? socket : hops[i + 1];
		if (!isTrusted(trusted, hops[i])) return hops[i];
	}
	return hops[0] ?? socket;
}
