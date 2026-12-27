/**
 * Pages whose address should never leave the browser: development servers,
 * routers, company intranets and the like. Gloss doesn't run on them, because
 * finding a page's highlights means asking the server about it.
 *
 * This goes by the address alone. It can't recognize an intranet that uses an
 * ordinary public domain name.
 */

/** Name endings reserved for local networks, or used only there. */
const LOCAL_NAME =
	/(^|\.)(localhost|local|localdomain|internal|intranet|lan|corp|home|home\.arpa|test)$/;

const PRIVATE_IPV4 = [
	/^0\./,
	/^10\./,
	/^127\./,
	/^169\.254\./,
	/^172\.(1[6-9]|2\d|3[01])\./,
	/^192\.168\./,
	// Shared by carriers, and by VPNs such as Tailscale.
	/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
];

export function isPrivatePage(address: string): boolean {
	let url: URL;
	try {
		url = new URL(address);
	} catch {
		return true;
	}
	if (url.protocol !== "https:" && url.protocol !== "http:") return true;
	// Credentials in an address are nobody else's business.
	if (url.username || url.password) return true;

	const host = url.hostname.toLowerCase().replace(/\.$/, "");
	if (host.startsWith("[")) return isPrivateIpv6(host.slice(1, -1));
	// `URL` has already turned every spelling of an IPv4 address into this one.
	if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
		return PRIVATE_IPV4.some((range) => range.test(host));
	}
	// A name without a dot only means something on the local network.
	return !host.includes(".") || LOCAL_NAME.test(host);
}

function isPrivateIpv6(address: string): boolean {
	return (
		address === "::" ||
		address === "::1" ||
		// Unique local, and link-local.
		/^f[cd][0-9a-f]{2}:/.test(address) ||
		/^fe[89ab][0-9a-f]:/.test(address) ||
		// An IPv4 address in IPv6 clothing. No public site is served this way.
		address.startsWith("::ffff:")
	);
}
