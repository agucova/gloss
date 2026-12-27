import type { UserSettings } from "./messages";

/**
 * Local copy of the signed-in user's settings, so a page load does not wait
 * for the server.
 */

const SETTINGS_KEY = "gloss.settings";
const TTL_MS = 5 * 60 * 1000;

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
	return {
		settings: entry.settings,
		fresh: Date.now() - entry.fetchedAt < TTL_MS,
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
