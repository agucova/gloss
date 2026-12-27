import { describe, expect, test } from "bun:test";

import type { UserSettings } from "../../utils/messages";

import {
	confirmedSettings,
	currentAudience,
	pageAudiences,
	READ_LATER,
	savedPageAudiences,
	savedWhen,
	saveRequest,
} from "./page-audience";

const settings = (extra: Partial<UserSettings> = {}): UserSettings => ({
	profileVisibility: "public",
	highlightsVisibility: "friends",
	bookmarksVisibility: "friends",
	highlightDisplayFilter: "friends",
	commentDisplayMode: "collapsed",
	themePreference: "system",
	savingToCurius: true,
	sendNewSaves: true,
	firstSendShown: true,
	...extra,
});
const page = {
	url: "https://example.com/a",
	title: "A page",
	favicon: null,
	ogImage: null,
	ogDescription: null,
	siteName: null,
};
const usual = (extra?: Partial<UserSettings>) =>
	currentAudience(settings(extra), null);

describe("the choices", () => {
	test("name Curius whenever a page would go there, and only then", () => {
		for (const { label, toCurius } of pageAudiences(settings())) {
			expect(label.includes("Curius")).toBe(toCurius);
		}
	});

	test("leave Curius out without a yes, or with saving closed", () => {
		for (const extra of [
			{ sendNewSaves: null },
			{ sendNewSaves: false },
			{ savingToCurius: false },
		]) {
			expect(pageAudiences(settings(extra)).map((a) => a.label)).toEqual([
				"Only me",
				"Gloss friends",
				"Anyone",
			]);
		}
	});
});

describe("the preselected audience", () => {
	test("follows the person's settings, with Curius if they said yes", () => {
		const cases = [
			["private", "Only me", "Only me"],
			["friends", "Friends and Curius", "Gloss friends"],
			["public", "Anyone, and on Curius", "Anyone"],
		] as const;
		for (const [bookmarksVisibility, sending, notSending] of cases) {
			expect(usual({ bookmarksVisibility })?.label).toBe(sending);
			expect(usual({ bookmarksVisibility, sendNewSaves: false })?.label).toBe(
				notSending
			);
		}
	});

	test("replaces a choice that is no longer offered", () => {
		const current = settings({ sendNewSaves: false });
		expect(currentAudience(current, "public-curius")?.label).toBe(
			"Gloss friends"
		);
	});
});

describe("a saved page", () => {
	test("isn't offered Curius when it can't go there", () => {
		const labels = savedPageAudiences(settings(), false).map((a) => a.label);
		expect(labels).toEqual(["Only me", "Gloss friends", "Anyone"]);
		expect(savedPageAudiences(settings(), true)).toHaveLength(5);
	});

	test("says when it was saved, with the year only if it differs", () => {
		const now = new Date(2026, 11, 27, 12);
		const on = (...date: [number, number, number]) =>
			savedWhen(new Date(...date).getTime(), now);
		expect(on(2026, 11, 27)).toBe("today");
		expect(on(2026, 2, 3)).not.toContain("2026");
		expect(on(2025, 2, 3)).toContain("2025");
	});
});

describe("confirmedSettings", () => {
	test("ignores cached settings, errors and an answer still on its way", () => {
		expect(confirmedSettings({ settings: settings(), fresh: true })).toEqual(
			settings()
		);
		expect(
			confirmedSettings({ settings: settings(), fresh: false })
		).toBeNull();
		expect(confirmedSettings({ error: "Offline" })).toBeNull();
		expect(confirmedSettings(undefined)).toBeNull();
	});
});

describe("saveRequest", () => {
	test("saves with exactly the audience shown", () => {
		for (const audience of pageAudiences(settings())) {
			expect(
				saveRequest(page, [], currentAudience(settings(), audience.id))
			).toMatchObject({
				visibility: audience.visibility,
				toCurius: audience.toCurius,
			});
		}
	});

	test("stays in Gloss when the settings are unknown", () => {
		const request = saveRequest(page, [], currentAudience(null, null));
		expect(request.toCurius).toBe(false);
		expect(request.visibility).toBeUndefined();
	});

	test("read later stays in Gloss, for the audience shown", () => {
		expect(saveRequest(page, [READ_LATER], usual())).toMatchObject({
			tags: [READ_LATER],
			visibility: "friends",
			toCurius: false,
		});
	});
});
