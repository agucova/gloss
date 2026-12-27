/**
 * Accept a post-login destination only if it stays on this origin.
 *
 * Resolving it the way the browser will is what makes this safe: `/\evil.com`
 * and `//evil.com` both look like paths but navigate to another host.
 */
export function sanitizeReturnTo(
	raw: string | null | undefined,
	origin: string
): string | null {
	if (!raw?.startsWith("/")) return null;
	try {
		const url = new URL(raw, origin);
		if (url.origin !== origin) return null;
		return url.pathname + url.search + url.hash;
	} catch {
		return null;
	}
}
