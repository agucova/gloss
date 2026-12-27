import { describe, expect, it } from "bun:test";

import { nextOnboardingStep } from "./onboarding";
import { sanitizeReturnTo } from "./return-to";
import { detectStore } from "./stores";

const ORIGIN = "https://gloss.space";

describe("sanitizeReturnTo", () => {
	it("keeps same-origin paths with their query", () => {
		expect(sanitizeReturnTo("/cli/authorize?request=1", ORIGIN)).toBe(
			"/cli/authorize?request=1"
		);
	});

	it.each([
		"//evil.com",
		"/\\evil.com",
		"/\t/evil.com",
		"https://evil.com",
		"javascript:alert(1)",
		"",
		null,
	])("rejects %p", (raw) => {
		expect(sanitizeReturnTo(raw, ORIGIN)).toBeNull();
	});
});

describe("detectStore", () => {
	it("maps browsers to the store they install from", () => {
		expect(detectStore("Mozilla/5.0 (Macintosh) Firefox/140.0")).toBe(
			"firefox"
		);
		expect(detectStore("Mozilla/5.0 Chrome/140.0 Safari/537.36 Edg/140")).toBe(
			"chrome"
		);
		expect(detectStore("Mozilla/5.0 Version/18 Safari/605.1.15")).toBeNull();
		expect(
			detectStore("Mozilla/5.0 (Linux; Android 15) Chrome/140")
		).toBeNull();
	});
});

describe("nextOnboardingStep", () => {
	const empty = { highlightCount: 0, bookmarkCount: 0, friendCount: 0 };

	it("asks for a username first, then welcomes an empty account", () => {
		expect(nextOnboardingStep(null)).toBe("/u/setup");
		expect(nextOnboardingStep(empty)).toBe("/u/setup");
		expect(nextOnboardingStep({ ...empty, username: "ada" })).toBe("/welcome");
	});

	it("sends an account with content home on any device", () => {
		expect(
			nextOnboardingStep({ ...empty, username: "ada", friendCount: 1 })
		).toBe("/");
	});
});
