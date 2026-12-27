import { beforeEach, expect, mock, test } from "bun:test";

import type { UserSettings } from "../utils/messages";

import { installBrowserStub } from "../test/setup";
import { readCachedSettings } from "../utils/settings-cache";

/** Questions to the server, answered by hand to control the order. */
let asked: PromiseWithResolvers<UserSettings>[] = [];

mock.module("../utils/api", () => ({
	api: { users: {} },
	getConvexClient: () => ({
		query: () => {
			const question = Promise.withResolvers<UserSettings>();
			asked.push(question);
			return question.promise;
		},
	}),
}));
mock.module("./convex", () => ({
	convexCall: (_name: string, run: () => Promise<unknown>) => run(),
}));

const { changeSettings, syncSettings } = await import("./settings");

const pause = (ms = 1) => new Promise((resolve) => setTimeout(resolve, ms));
const settings = (sendNewSaves: boolean) =>
	({ sendNewSaves, themePreference: "system" }) as UserSettings;
const cached = async () => (await readCachedSettings())?.settings.sendNewSaves;
async function questions(count: number) {
	while (asked.length < count) await pause();
}

beforeEach(async () => {
	installBrowserStub();
	asked = [];
	const first = syncSettings();
	await questions(1);
	asked[0]?.resolve(settings(true));
	await first;
	asked = [];
	expect(await cached()).toBe(true);
});

test("an answer from before the change can't undo turning Curius off", async () => {
	const outdated = syncSettings();
	await questions(1);
	await changeSettings({ sendNewSaves: false }, async () => "ok");
	expect(await cached()).toBe(false);

	asked[0]?.resolve(settings(true));
	expect(await outdated).toMatchObject({ settings: { sendNewSaves: false } });
	expect(await cached()).toBe(false);
});

test("a question asked during the change waits for it", async () => {
	const write = Promise.withResolvers<string>();
	const change = changeSettings({ sendNewSaves: false }, () => write.promise);
	const sync = syncSettings();
	await pause(5);
	expect(asked).toHaveLength(0);
	write.resolve("ok");
	await change;
	await questions(1);
	asked[0]?.resolve(settings(false));
	await sync;
	expect(await cached()).toBe(false);
});

test("a change the server refused changes nothing here", async () => {
	await changeSettings({ sendNewSaves: false }, async () => ({
		error: "No",
	}));
	expect(await cached()).toBe(true);
});

test("answers arriving out of order leave the newest", async () => {
	const older = syncSettings();
	await questions(1);
	const newer = syncSettings();
	await questions(2);
	asked[1]?.resolve(settings(false));
	expect(await newer).toMatchObject({ settings: { sendNewSaves: false } });
	asked[0]?.resolve(settings(true));
	expect(await older).toMatchObject({ settings: { sendNewSaves: false } });
	expect(await cached()).toBe(false);
});
