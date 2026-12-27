/**
 * The cookie that keeps someone signed in to Curius. Curius uses Better Auth,
 * whose cookie is named `better-auth.session_token`, with a prefix on HTTPS.
 *
 * It grants full access to the account. Never log it or return it to a client.
 */
export interface CuriusSession {
	name: string;
	value: string;
	/** When the browser would drop it. Left out for a browser-session cookie. */
	expiresAt?: number;
}

const SESSION_COOKIE = /(^|[.-])session_token$/;

export function isSessionCookie(name: string): boolean {
	return SESSION_COOKIE.test(name);
}

/**
 * Apply a response's `Set-Cookie` headers to the session. Returns the same
 * object if nothing changed, and null if Curius ended the session.
 */
export function applySetCookie(
	session: CuriusSession,
	setCookies: string[],
	now = Date.now()
): CuriusSession | null {
	let current: CuriusSession | null = session;
	for (const header of setCookies) {
		const [pair = "", ...attributes] = header.split(";");
		const separator = pair.indexOf("=");
		if (pair.slice(0, separator).trim() !== session.name) continue;
		const value = pair.slice(separator + 1).trim();
		const expiresAt = expiryOf(attributes, now);
		const isDeleted =
			value === "" || (expiresAt !== undefined && expiresAt <= now);
		current = isDeleted ? null : { name: session.name, value, expiresAt };
	}
	return current;
}

function expiryOf(attributes: string[], now: number): number | undefined {
	const values = new Map(
		attributes.map((attribute) => {
			const [key = "", ...rest] = attribute.split("=");
			return [key.trim().toLowerCase(), rest.join("=").trim()];
		})
	);
	// `Max-Age` wins over `Expires`, as in browsers.
	const maxAge = Number(values.get("max-age") || Number.NaN);
	if (!Number.isNaN(maxAge)) return now + maxAge * 1000;
	const expires = Date.parse(values.get("expires") ?? "");
	return Number.isNaN(expires) ? undefined : expires;
}
