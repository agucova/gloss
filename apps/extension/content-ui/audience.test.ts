import { describe, expect, it } from "bun:test";

import type { UserSettings } from "../utils/messages";

import {
	afterDeleting,
	audienceOf,
	audiences,
	canRemoveCopy,
	copyStatus,
	defaultAudience,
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
const sending = settings({
	savingToCurius: true,
	sendNewSaves: true,
	curiusSync: "ok",
});
const copy = (state: "waiting" | "sent", createdByGloss = true) => ({
	toCurius: true,
	curius: { state, createdByGloss },
});
const removing = {
	toCurius: false,
	curius: { ...copy("sent").curius, removing: true as const },
};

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
			expect(defaultAudience(off, false).id).toBe("friends");
			expect(canRemoveCopy(copy("sent"), off)).toBe(false);
		}
	});

	it("never sends what only the author can see", () => {
		const secretive = settings({ ...sending, highlightsVisibility: "private" });
		expect(defaultAudience(secretive, false).id).toBe("private");
		const onlyMe = audiences(sending).find(({ id }) => id === "private");
		expect(onlyMe?.toCurius).toBe(false);
	});

	it("starts new highlights at the person's usual audience", () => {
		const usual = (extra: Partial<UserSettings>) =>
			defaultAudience(settings({ ...sending, ...extra }), false).id;
		expect(usual({ highlightsVisibility: "public" })).toBe("public-curius");
		expect(usual({ sendNewSaves: false })).toBe("friends");
		expect(
			usual({ highlightsVisibility: "public", savingToCurius: false })
		).toBe("public");
	});

	it("starts at only the reader in a private window", () => {
		for (const any of [null, sending, settings({})]) {
			expect(defaultAudience(any, true).id).toBe("private");
		}
	});

	it("tells friends apart from friends and Curius", () => {
		expect(defaultAudience(sending, false).id).toBe("friends-curius");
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

	it("can remove copies whenever Curius is connected", () => {
		const removable = (extra: Partial<UserSettings>) =>
			canRemoveCopy(copy("sent"), settings({ ...sending, ...extra }));
		// Someone who stopped sending may well want back what was sent.
		expect(removable({ sendNewSaves: false })).toBe(true);
		expect(removable({ sendNewSaves: null })).toBe(true);
		expect(removable({ curiusSync: "login" })).toBe(true);
		expect(removable({ curiusSync: "trouble" })).toBe(true);
		expect(removable({ curiusSync: null })).toBe(false);
		expect(removable({ curiusSync: undefined })).toBe(false);
		expect(removable({ savingToCurius: false })).toBe(false);
	});

	it("never calls something removed while it may still be public", () => {
		const status = (curiusSync: UserSettings["curiusSync"]) =>
			copyStatus("private", removing, settings({ ...sending, curiusSync }));
		expect(status("ok")).toBe("removing");
		expect(status("login")).toBe("removing-after-login");
		expect(status("trouble")).toBe("removing-later");
		expect(status(undefined)).toBe("removing-later");
		expect(status(null)).toBe("removing-later");
	});

	it("says after deleting what becomes of the copy", () => {
		const said = (extra: Partial<UserSettings>, item = copy("sent")) =>
			afterDeleting(item, settings({ ...sending, ...extra }));
		expect(said({})).toContain("Removing it from Curius");
		expect(said({ sendNewSaves: false })).toContain("Removing it");
		expect(said({ curiusSync: "trouble" })).toContain("as soon as we can");
		expect(said({ curiusSync: null })).toContain("still on Curius");
		expect(said({}, copy("sent", false))).toContain("It's still on Curius");
		expect(said({ curiusSync: undefined })).toContain("may still be");
		expect(said({}, copy("waiting"))).toBeNull();
		expect(afterDeleting({}, sending)).toBeNull();
	});

	it("notices a copy that outlived a narrower audience", () => {
		expect(copyStatus("friends", copy("waiting"), sending)).toBe("waiting");
		expect(copyStatus("friends", copy("sent"), sending)).toBe("sent");
		expect(copyStatus("private", copy("sent"), sending)).toBe("left-behind");
		expect(
			copyStatus("friends", { ...copy("sent"), toCurius: false }, sending)
		).toBe("left-behind");
		expect(copyStatus("friends", {}, sending)).toBeNull();
	});
});
