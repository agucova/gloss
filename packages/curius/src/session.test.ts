import { describe, expect, test } from "bun:test";

import { applySetCookie, isSessionCookie } from "./session";

const NAME = "__Secure-better-auth.session_token";
const session = { name: NAME, value: "old", expiresAt: 5000 };

describe("isSessionCookie", () => {
	test("matches the session cookie, prefixed or not, and nothing else", () => {
		expect(isSessionCookie(NAME)).toBe(true);
		expect(isSessionCookie("better-auth.session_token")).toBe(true);
		for (const name of [
			"__Secure-better-auth.session_data",
			"state",
			"theme",
		]) {
			expect(isSessionCookie(name)).toBe(false);
		}
	});
});

describe("applySetCookie", () => {
	test("keeps the session when nothing concerns it", () => {
		expect(applySetCookie(session, [], 0)).toBe(session);
		expect(applySetCookie(session, ["theme=dark; Path=/"], 0)).toBe(session);
	});

	test("takes over a rotated value and its expiry", () => {
		expect(
			applySetCookie(session, [`${NAME}=a%2Bb=; Path=/; Max-Age=60`], 1000)
		).toEqual({ name: NAME, value: "a%2Bb=", expiresAt: 61_000 });
	});

	test("notices the session being ended", () => {
		expect(applySetCookie(session, [`${NAME}=; Max-Age=0`], 0)).toBeNull();
		expect(
			applySetCookie(session, [
				`${NAME}=x; Expires=Thu, 01 Jan 1970 00:00:00 GMT`,
			])
		).toBeNull();
	});
});
