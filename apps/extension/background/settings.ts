import type { MessageResponse, UserSettings } from "../utils/messages";
import type { Theme } from "../utils/theme";

import { api, getConvexClient } from "../utils/api";
import { isErrorResponse } from "../utils/messages";
import { cacheSettings, readCachedSettings } from "../utils/settings-cache";
import { convexCall } from "./convex";

const DEFAULT_SETTINGS: UserSettings = {
	profileVisibility: "public",
	highlightsVisibility: "friends",
	bookmarksVisibility: "public",
	highlightDisplayFilter: "friends",
	commentDisplayMode: "collapsed",
	themePreference: "system",
	savingToCurius: false,
	sendNewSaves: null,
	firstSendShown: false,
};

/** Read by `utils/theme.ts` on every surface, signed in or not. */
const THEME_KEY = "theme";

export async function syncSettings(): Promise<
	MessageResponse<"SYNC_USER_SETTINGS">
> {
	const result = await convexCall("load your settings", () =>
		getConvexClient().query(api.users.getSettings)
	);
	if (isErrorResponse(result) || !result) {
		const cached = await readCachedSettings();
		return { settings: cached?.settings ?? DEFAULT_SETTINGS, fresh: false };
	}
	await cacheSettings(result);
	await browser.storage.sync.set({ [THEME_KEY]: result.themePreference });
	return { settings: result, fresh: true };
}

export async function getSettings(): Promise<
	MessageResponse<"GET_USER_SETTINGS">
> {
	const cached = await readCachedSettings();
	return cached?.fresh ? { settings: cached.settings } : await syncSettings();
}

export async function updateTheme(
	themePreference: Theme
): Promise<MessageResponse<"UPDATE_THEME_PREFERENCE">> {
	await browser.storage.sync.set({ [THEME_KEY]: themePreference });
	const cached = await readCachedSettings();
	if (cached) await cacheSettings({ ...cached.settings, themePreference });

	const result = await convexCall("save the theme", () =>
		getConvexClient().mutation(
			api.users.updateSettings,
			{ themePreference },
			{ skipQueue: true }
		)
	);
	return isErrorResponse(result) ? result : { success: true };
}
