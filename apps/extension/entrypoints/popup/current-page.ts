import type { PageMetadata } from "../../utils/metadata";

import { isPrivatePage } from "../../utils/private-page";

const WWW_PREFIX = /^www\./;

/** Sites where browsers don't let extensions run on the page. */
const PROTECTED_SITES = new Set([
	"chromewebstore.google.com",
	"addons.mozilla.org",
]);

export type PageKind =
	/**
	 * A page that can be saved. `scriptable` is false where Gloss doesn't run.
	 * `isPrivate` is for local and company networks: nothing about those is sent
	 * until the person presses Save.
	 */
	| { kind: "web"; domain: string; scriptable: boolean; isPrivate: boolean }
	/** Browser settings, local files and the like. */
	| { kind: "unsupported" };

export function classifyPage(url: string | undefined): PageKind {
	if (!url || !URL.canParse(url)) return { kind: "unsupported" };
	const parsed = new URL(url);
	// Saving an address with a password in it would store the password.
	if (
		!/^https?:$/.test(parsed.protocol) ||
		parsed.username ||
		parsed.password
	) {
		return { kind: "unsupported" };
	}
	const isPrivate = isPrivatePage(url);
	return {
		kind: "web",
		domain: parsed.hostname.replace(WWW_PREFIX, ""),
		scriptable: !isPrivate && !PROTECTED_SITES.has(parsed.hostname),
		isPrivate,
	};
}

/** Whether Gloss may ask about a page, or save it, without being told to. */
export function mayAsk(page: {
	isPrivate: boolean;
	incognito: boolean;
}): boolean {
	return !page.isPrivate && !page.incognito;
}

/** Whether opening the popup saves the page. */
export function savesOnOpen({
	signedIn,
	offline,
	page,
}: {
	signedIn: boolean;
	offline: boolean;
	page: { isPrivate: boolean; incognito: boolean; enabled: boolean } | null;
}): boolean {
	return signedIn && !offline && page !== null && page.enabled && mayAsk(page);
}

export interface CurrentPage {
	tabId: number;
	page: PageKind;
	metadata: PageMetadata;
}

/**
 * The tab the popup is about: the active one. If the popup itself was opened
 * as a tab, that is instead the web page used most recently in this window.
 */
export async function findCurrentTab() {
	const ownTab = await browser.tabs.getCurrent();
	if (!ownTab) {
		const [active] = await browser.tabs.query({
			active: true,
			currentWindow: true,
		});
		return active;
	}
	const pages = await browser.tabs.query({
		currentWindow: true,
		url: ["http://*/*", "https://*/*"],
	});
	return pages.toSorted(
		(a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0)
	)[0];
}
