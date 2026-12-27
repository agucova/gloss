/**
 * Preferences for the in-page UI, synced with the browser profile.
 */

export type IndicatorCorner =
	| "top-right"
	| "top-left"
	| "bottom-right"
	| "bottom-left";

const INDICATOR_CORNER_KEY = "glossIndicatorCorner";
const DISABLED_DOMAINS_KEY = "glossDisabledDomains";

export function siteName(): string {
	return location.hostname.replace(/^www\./, "");
}

export async function loadIndicatorCorner(): Promise<IndicatorCorner> {
	const stored = await browser.storage.sync.get(INDICATOR_CORNER_KEY);
	return (
		(stored[INDICATOR_CORNER_KEY] as IndicatorCorner | undefined) ?? "top-right"
	);
}

export async function saveIndicatorCorner(
	corner: IndicatorCorner
): Promise<void> {
	await browser.storage.sync.set({ [INDICATOR_CORNER_KEY]: corner });
}

export async function loadDisabledDomains(): Promise<string[]> {
	const stored = await browser.storage.sync.get(DISABLED_DOMAINS_KEY);
	return (stored[DISABLED_DOMAINS_KEY] as string[] | undefined) ?? [];
}

export async function isSiteEnabled(): Promise<boolean> {
	return !(await loadDisabledDomains()).includes(siteName());
}

export async function saveDisabledDomains(domains: string[]): Promise<void> {
	await browser.storage.sync.set({ [DISABLED_DOMAINS_KEY]: domains });
}

export async function disableSite(): Promise<void> {
	const domains = new Set(await loadDisabledDomains());
	await saveDisabledDomains([...domains.add(siteName())]);
}

/** Run `callback` when Gloss is turned on or off for this site anywhere. */
export function onSiteEnabledChange(
	callback: (enabled: boolean) => void
): () => void {
	const listener = async (changes: Record<string, unknown>, area: string) => {
		if (area !== "sync" || !(DISABLED_DOMAINS_KEY in changes)) return;
		callback(await isSiteEnabled());
	};
	browser.storage.onChanged.addListener(listener);
	return () => browser.storage.onChanged.removeListener(listener);
}
