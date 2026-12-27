const WWW = /^www\./;
const FILE_EXTENSION = /\.(html?|php|aspx?|pdf)$/i;
const SLUG_SEPARATORS = /[-_]+/g;
const TEXT_FRAGMENT_WORDS = 6;

/** Returns the URL only when it is safe to use as a link target. */
export function safeHref(url: string): string | undefined {
	try {
		const { protocol } = new URL(url);
		return protocol === "http:" || protocol === "https:" ? url : undefined;
	} catch {
		return undefined;
	}
}

export function getDomain(url: string): string {
	try {
		return new URL(url).hostname.replace(WWW, "");
	} catch {
		return url;
	}
}

/** Identity of a page for grouping, ignoring `www.` and a trailing slash. */
export function pageKey(url: string): string {
	try {
		const { hostname, pathname, search } = new URL(url);
		const path = pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
		return `${hostname.replace(WWW, "")}${path}${search}`;
	} catch {
		return url;
	}
}

/**
 * A readable name for a page whose title we were never given. Slugs of one
 * word ("ttft", "8f3a91c2") say less than the domain, as do dotted ids.
 */
export function titleFromUrl(url: string): string {
	try {
		const segment = new URL(url).pathname.split("/").filter(Boolean).at(-1);
		const words = decodeURIComponent(segment ?? "")
			.replace(FILE_EXTENSION, "")
			.split(SLUG_SEPARATORS)
			.filter(Boolean);
		if (words.length < 2) return getDomain(url);
		const title = words.join(" ");
		return title.charAt(0).toUpperCase() + title.slice(1);
	} catch {
		return getDomain(url);
	}
}

function encodeFragment(text: string): string {
	// `-`, `,` and `&` are syntax inside a text directive.
	return encodeURIComponent(text).replaceAll("-", "%2D");
}

/**
 * Link to a passage rather than the top of its page, using a text fragment.
 * Browsers without support, and pages whose text has changed, just open the
 * page normally.
 */
export function passageHref(url: string, text: string): string | undefined {
	const href = safeHref(url);
	if (!href) return undefined;
	const words = text.trim().split(/\s+/).filter(Boolean);
	if (words.length === 0) return href;
	const directive =
		words.length <= TEXT_FRAGMENT_WORDS * 2
			? encodeFragment(words.join(" "))
			: `${encodeFragment(words.slice(0, TEXT_FRAGMENT_WORDS).join(" "))},${encodeFragment(words.slice(-TEXT_FRAGMENT_WORDS).join(" "))}`;
	return `${href}${href.includes("#") ? "" : "#"}:~:text=${directive}`;
}
