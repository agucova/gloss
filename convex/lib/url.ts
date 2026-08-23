/**
 * Normalize a URL for consistent storage and lookup.
 * - Removes fragment (hash)
 * - Removes common tracking parameters
 * - Lowercases the hostname
 * - Removes trailing slash from path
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
 * Generate a SHA-256 hash of a URL for efficient indexing.
 */
export async function hashUrl(url: string): Promise<string> {
	const normalizedUrl = normalizeUrl(url);
	const encoder = new TextEncoder();
	const data = encoder.encode(normalizedUrl);
	const hashBuffer = await crypto.subtle.digest("SHA-256", data);
	const hashArray = Array.from(new Uint8Array(hashBuffer));
	return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Extract the domain from a URL string.
 */
export function extractDomain(url: string): string {
	try {
		const parsed = new URL(url);
		return parsed.hostname.replace(/^www\./, "");
	} catch {
		return "";
	}
}

/**
 * Schemes a user-supplied profile link may use. `javascript:` is the reason
 * this list exists, but the allowlist shape also refuses `data:`, `blob:` and
 * anything a future browser adds.
 */
const SAFE_PROFILE_URL_SCHEMES = new Set(["http:", "https:"]);

/**
 * Normalize a user-supplied external link, or return null when it must not be
 * rendered as a link at all.
 *
 * A URL's scheme and its hostname are independent, so
 * `javascript://gloss.space/%0a<code>` parses with `hostname === "gloss.space"`
 * while executing on click — a profile page that labels a link by its hostname
 * would show a trustworthy-looking name over an executable href. Validating
 * here means the database never holds one, so every reader is covered rather
 * than only the components that remember to check.
 */
export function safeProfileUrl(raw: string): string | null {
	const trimmed = raw.trim();
	if (!trimmed) return null;
	let parsed: URL;
	try {
		parsed = new URL(trimmed);
	} catch {
		return null;
	}
	if (!SAFE_PROFILE_URL_SCHEMES.has(parsed.protocol)) return null;
	return parsed.href;
}
