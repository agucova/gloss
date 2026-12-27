export interface Store {
	name: string;
	/**
	 * Null until the listing is public. Setting it is all it takes to change what
	 * the landing and install pages say.
	 */
	url: string | null;
}

/** Where the extension can be installed from. */
export const STORES: Record<"chrome" | "firefox", Store> = {
	chrome: { name: "Chrome Web Store", url: null },
	firefox: {
		name: "Firefox Add-ons",
		url: "https://addons.mozilla.org/firefox/addon/gloss-space/",
	},
};

export type StoreId = keyof typeof STORES;

/** Which store serves this browser, or null when Gloss cannot run in it. */
export function detectStore(userAgent: string): StoreId | null {
	if (/Android|iPhone|iPad|Mobile/i.test(userAgent)) return null;
	if (/Firefox\//.test(userAgent)) return "firefox";
	// Edge, Brave, Arc and Opera all identify as Chrome and install from its store.
	if (/Chrome\//.test(userAgent)) return "chrome";
	return null;
}
