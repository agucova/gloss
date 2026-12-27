import type { UserSettings } from "./messages";

/**
 * Local copy of the signed-in user's settings, so a page load does not wait
 * for the server.
 */

const SETTINGS_KEY = "gloss.settings";
const TTL_MS = 5 * 60 * 1000;
/** A Curius login can expire at any time, so that part is soon forgotten. */
const CURIUS_SYNC_TTL_MS = 30 * 1000;

interface CacheEntry {
	settings: UserSettings;
	fetchedAt: number;
}

export async function readCachedSettings(): Promise<{
	settings: UserSettings;
	fresh: boolean;
} | null> {
	const stored = await browser.storage.local.get(SETTINGS_KEY);
	const entry = stored[SETTINGS_KEY] as CacheEntry | undefined;
	if (!entry) return null;
	const age = Date.now() - entry.fetchedAt;
	const { curiusSync, ...settings } = entry.settings;
	return {
		settings:
			curiusSync !== undefined && age < CURIUS_SYNC_TTL_MS
				? { ...settings, curiusSync }
				: settings,
		fresh: age < TTL_MS,
	};
}

export async function cacheSettings(settings: UserSettings): Promise<void> {
	await browser.storage.local.set({
		[SETTINGS_KEY]: { settings, fetchedAt: Date.now() } satisfies CacheEntry,
	});
}

export async function clearSettingsCache(): Promise<void> {
	await browser.storage.local.remove(SETTINGS_KEY);
}

/**
 * Run `callback` whenever newer settings arrive, in any part of the extension,
 * and with null once they are gone, as after signing out. Returns a function
 * that stops listening.
 */
export function onSettingsChange(
	callback: (settings: UserSettings | null) => void
): () => void {
	const listener = (
		changes: Record<string, { newValue?: unknown }>,
		area: string
	) => {
		const change = changes[SETTINGS_KEY];
		if (area !== "local" || !change) return;
		callback((change.newValue as CacheEntry | undefined)?.settings ?? null);
	};
	browser.storage.onChanged.addListener(listener);
	return () => browser.storage.onChanged.removeListener(listener);
}
