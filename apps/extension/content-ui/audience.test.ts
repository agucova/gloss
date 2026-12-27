import { describe, expect, it } from "bun:test";

import type { UserSettings } from "../utils/messages";

import {
	audienceOf,
	audiences,
	canRemoveCopy,
	copyStatus,
	sendsByDefault,
} from "./audience";

const settings = (extra: Partial<UserSettings>): UserSettings => ({
	profileVisibility: "public",
	highlightsVisibility: "friends",
	bookmarksVisibility: "public",
	highlightDisplayFilter: "friends",
	commentDisplayMode: "collapsed",
	themePreference: "system",
	savingToCurius: false,
	sendNewSaves: null,
	firstSendShown: false,
	...extra,
});
const sending = settings({ savingToCurius: true, sendNewSaves: true });
const copy = (state: "waiting" | "sent", createdByGloss = true) => ({
	toCurius: true,
	curius: { state, createdByGloss },
});

describe("saving to Curius", () => {
	it("is off unless it is offered and the person said yes", () => {
		for (const off of [
			null,
			settings({}),
			settings({ savingToCurius: true }),
			settings({ savingToCurius: true, sendNewSaves: null }),
			settings({ sendNewSaves: true }),
			// Cached before the server had these fields.
			{ ...settings({}), savingToCurius: undefined } as never,
		]) {
			expect(audiences(off).map(({ id }) => id)).toEqual([
				"private",
				"friends",
				"public",
			]);
			expect(audiences(off).some(({ toCurius }) => toCurius)).toBe(false);
			expect(sendsByDefault(off)).toBe(false);
			expect(canRemoveCopy(copy("sent"), off)).toBe(false);
		}
	});

	it("never sends what only the author can see", () => {
		const secretive = settings({ ...sending, highlightsVisibility: "private" });
		expect(sendsByDefault(secretive)).toBe(false);
		const onlyMe = audiences(sending).find(({ id }) => id === "private");
		expect(onlyMe?.toCurius).toBe(false);
	});

	it("tells friends apart from friends and Curius", () => {
		expect(sendsByDefault(sending)).toBe(true);
		expect(audienceOf("friends", { toCurius: true }, sending)).toBe(
			"friends-curius"
		);
		expect(audienceOf("friends", {}, sending)).toBe("friends");
		expect(audienceOf("friends", { toCurius: true }, null)).toBe("friends");
	});

	it("names Curius in every choice that sends something there", () => {
		const offered = audiences(sending);
		expect(offered.map(({ label }) => label)).toEqual([
			"Only me",
			"Gloss friends",
			"Friends and Curius",
			"Anyone",
			"Anyone, and on Curius",
		]);
		for (const { label, toCurius } of offered) {
			expect(label.includes("Curius")).toBe(toCurius);
		}
		expect(audienceOf("public", { toCurius: true }, sending)).toBe(
			"public-curius"
		);
		expect(audienceOf("public", { toCurius: false }, sending)).toBe("public");
	});

	it("removes only copies that Gloss made", () => {
		expect(canRemoveCopy(copy("sent"), sending)).toBe(true);
		expect(canRemoveCopy(copy("sent", false), sending)).toBe(false);
		expect(canRemoveCopy(copy("waiting"), sending)).toBe(false);
	});

	it("notices a copy that outlived a narrower audience", () => {
		expect(copyStatus("friends", copy("waiting"))).toBe("waiting");
		expect(copyStatus("friends", copy("sent"))).toBe("sent");
		expect(copyStatus("private", copy("sent"))).toBe("left-behind");
		expect(copyStatus("friends", { ...copy("sent"), toCurius: false })).toBe(
			"left-behind"
		);
		expect(copyStatus("friends", {})).toBeNull();
	});
});
