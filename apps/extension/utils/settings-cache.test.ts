import { afterEach, beforeEach, expect, setSystemTime, test } from "bun:test";

import type { UserSettings } from "./messages";

import { installBrowserStub } from "../test/setup";
import { cacheSettings, readCachedSettings } from "./settings-cache";

beforeEach(() => {
	installBrowserStub();
	setSystemTime(new Date("2026-01-01T00:00:00Z"));
});
afterEach(() => {
	setSystemTime();
});

test("the state of Curius is forgotten well before the other settings", async () => {
	const settings = { sendNewSaves: true, curiusSync: "ok" } as UserSettings;
	await cacheSettings(settings);
	expect(await readCachedSettings()).toEqual({ settings, fresh: true });

	setSystemTime(new Date("2026-01-01T00:01:00Z"));
	const later = await readCachedSettings();
	expect(later?.fresh).toBe(true);
	expect(later?.settings).not.toHaveProperty("curiusSync");
});
