import { ConvexError } from "convex/values";

import { LIMITS } from "./limits";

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
 * The `urlHash` a page is stored under. Rows have always been hashed from an
 * address normalized beforehand, and normalizing twice isn't quite the same as
 * once: each pass takes one trailing slash.
 */
export function hashPage(url: string): Promise<string> {
	return hashUrl(normalizeUrl(url));
}

const BUCKET_PREFIX = /^[0-9a-f]{4}$/;

/**
 * Check a bucket prefix: the first four characters of a page's `urlHash`.
 *
 * Clients look up the page someone is reading by this alone and pick out the
 * exact matches themselves, so we learn only that it is one of a great many
 * pages. Anything longer would say more and is refused. Prefixes must never be
 * stored or logged, so the error doesn't repeat what was sent.
 */
export function parseBucket(urlHashPrefix: string | undefined): string {
	if (urlHashPrefix === undefined || !BUCKET_PREFIX.test(urlHashPrefix)) {
		throw new ConvexError(
			"urlHashPrefix must be exactly 4 lowercase hex characters."
		);
	}
	return urlHashPrefix;
}

/** Just past every hash that starts with this prefix. */
export function bucketEnd(prefix: string): string {
	return `${prefix}g`;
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

/**
 * Normalize the URL of a page being saved, refusing anything that isn't an
 * ordinary web page. Saved URLs are rendered as links to other people.
 */
export function parseWebUrl(raw: string): string {
	if (raw.length > LIMITS.url || !safeProfileUrl(raw)) {
		throw new ConvexError("Only http:// and https:// pages can be saved.");
	}
	return normalizeUrl(raw);
}

/** Text a bookmark is found by. */
export function highlightSearchContent(highlight: {
	text: string;
	title?: string;
	url: string;
}): string {
	return [
		highlight.text,
		highlight.title?.trim().slice(0, LIMITS.title),
		extractDomain(highlight.url),
	]
		.filter(Boolean)
		.join(" ");
}

export function bookmarkSearchContent(bookmark: {
	title?: string;
	description?: string;
	siteName?: string;
	url: string;
}): string {
	return [
		bookmark.title,
		bookmark.description,
		bookmark.siteName,
		extractDomain(bookmark.url),
	]
		.filter(Boolean)
		.join(" ");
}
