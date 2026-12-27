import type { PageMetadata } from "../../utils/metadata";

import { isPrivatePage } from "../../utils/private-page";

const WWW_PREFIX = /^www\./;

/** Sites where browsers don't let extensions run on the page. */
const PROTECTED_SITES = new Set([
	"chromewebstore.google.com",
	"addons.mozilla.org",
]);

export type PageKind =
	/** An ordinary page. `scriptable` is false where we can save but not run. */
	| { kind: "web"; domain: string; scriptable: boolean }
	/** Browser settings, local files, private networks and the like. */
	| { kind: "unsupported" };

export function classifyPage(url: string | undefined): PageKind {
	if (!url || isPrivatePage(url)) return { kind: "unsupported" };
	const parsed = new URL(url);
	return {
		kind: "web",
		domain: parsed.hostname.replace(WWW_PREFIX, ""),
		scriptable: !PROTECTED_SITES.has(parsed.hostname),
	};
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
