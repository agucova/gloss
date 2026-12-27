/**
 * URL normalization and hashing used by the extension to look up highlights
 * against Convex. Mirror of `convex/lib/url.ts` — kept in sync manually for
 * now. Consolidate into a shared package when there's a natural home.
 */

export function normalizeUrl(urlString: string): string {
	const url = new URL(urlString);

	url.hostname = url.hostname.toLowerCase();
	url.hash = "";

	const trackingParams = [
		"utm_source",
		"utm_medium",
		"utm_campaign",
		"utm_term",
		"utm_content",
		"fbclid",
		"gclid",
		"ref",
		"source",
	];
	for (const param of trackingParams) {
		url.searchParams.delete(param);
	}

	url.searchParams.sort();

	if (url.pathname.length > 1 && url.pathname.endsWith("/")) {
		url.pathname = url.pathname.slice(0, -1);
	}

	return url.toString();
}

/**
 * Identify a page to the server without giving its address. Stored pages were
 * normalized before they were hashed, which normalizes again. That matters for
 * a few addresses, such as those ending in "//".
 */
export async function hashPage(url: string): Promise<string> {
	const data = new TextEncoder().encode(normalizeUrl(normalizeUrl(url)));
	const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
	return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join(
		""
	);
}
