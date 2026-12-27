import { describe, expect, test } from "bun:test";

import { sessionTokenOf } from "./session-cookie";

const NAME = "__Secure-better-auth.session_token";

describe("sessionTokenOf", () => {
	test("reads the token next to other cookies", () => {
		const record = {
			"__Secure-better-auth.convex_jwt": { value: "jwt", expires: null },
			[NAME]: { value: "abc", expires: null },
		};
		expect(sessionTokenOf(JSON.stringify(record))).toBe("abc");
	});

	test("treats expired, empty, missing and broken records as signed out", () => {
		const expired = { [NAME]: { value: "abc", expires: "2020-01-01" } };
		const empty = { [NAME]: { value: "", expires: null } };
		expect(sessionTokenOf(JSON.stringify(expired))).toBeNull();
		expect(sessionTokenOf(JSON.stringify(empty))).toBeNull();
		for (const value of [null, "", "{}", "null", "not json"]) {
			expect(sessionTokenOf(value)).toBeNull();
		}
	});
});
