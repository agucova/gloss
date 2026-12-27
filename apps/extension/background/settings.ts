import type {
	ErrorResponse,
	MessageResponse,
	UserSettings,
} from "../utils/messages";
import type { Theme } from "../utils/theme";

import { api, getConvexClient } from "../utils/api";
import { readAuthRecord } from "../utils/auth-state";
import { isErrorResponse } from "../utils/messages";
import { cacheSettings, readCachedSettings } from "../utils/settings-cache";
import { convexCall } from "./convex";
import { trackWrite, writesSettled } from "./pending-writes";

/**
 * For when the server has never answered. Nothing is saved with these: a save
 * without confirmed settings leaves the audience to the server.
 */
const DEFAULT_SETTINGS: UserSettings = {
	profileVisibility: "public",
	highlightsVisibility: "friends",
	bookmarksVisibility: "friends",
	highlightDisplayFilter: "friends",
	commentDisplayMode: "collapsed",
	themePreference: "system",
	savingToCurius: false,
	sendNewSaves: null,
	firstSendShown: false,
};

/** Read by `utils/theme.ts` on every surface, signed in or not. */
const THEME_KEY = "theme";

type Synced = MessageResponse<"SYNC_USER_SETTINGS">;

/** Counts questions to the server and changes made here, to spot old answers. */
let version = 0;
let latest: Promise<Synced> | null = null;

/** Ask the server for the settings, and pass them on to every open page. */
export async function syncSettings(): Promise<Synced> {
	const mine = fetchSettings(++version);
	latest = mine;
	const result = await mine;
	// Answers can arrive out of order. The question asked last knows best.
	return latest === mine ? result : await latest;
}

/**
 * Carry out a change to the settings, and pass it on before answering. An
 * answer about the time before it must not undo it, least of all when someone
 * just stopped sending to Curius.
 */
export async function changeSettings<T>(
	changes: Partial<UserSettings>,
	write: () => Promise<T | ErrorResponse>
): Promise<T | ErrorResponse> {
	version++;
	const result = await trackWrite(write());
	if (isErrorResponse(result)) return result;
	version++;
	const cached = await readCachedSettings();
	if (cached) await cacheSettings({ ...cached.settings, ...changes });
	return result;
}

async function fetchSettings(asked: number): Promise<Synced> {
	await writesSettled();
	const owner = (await readAuthRecord())?.userId;
	const result = await convexCall("load your settings", () =>
		getConvexClient().query(api.users.getSettings)
	);
	if (isErrorResponse(result) || !result) {
		const cached = await readCachedSettings();
		return { settings: cached?.settings ?? DEFAULT_SETTINGS, fresh: false };
	}
	if (asked !== version || owner !== (await readAuthRecord())?.userId) {
		const cached = await readCachedSettings();
		return {
			settings: cached?.settings ?? DEFAULT_SETTINGS,
			fresh: cached !== null,
		};
	}
	await cacheSettings(result);
	await browser.storage.sync.set({ [THEME_KEY]: result.themePreference });
	return { settings: result, fresh: true };
}

export async function getSettings(): Promise<
	MessageResponse<"GET_USER_SETTINGS">
> {
	const cached = await readCachedSettings();
	if (!cached?.fresh) return await syncSettings();
	// Whether Curius can be reached is forgotten sooner than the rest. Ask again
	// without keeping the page waiting: it hears of the answer by itself.
	if (cached.settings.curiusSync === undefined) void syncSettings();
	return { settings: cached.settings };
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
