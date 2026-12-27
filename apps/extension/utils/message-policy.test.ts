import { describe, expect, test } from "bun:test";

import { isAllowedSender } from "./message-policy";

const origins = {
	extension: "chrome-extension://abc",
	web: "https://gloss.space",
};
const popup = { url: "chrome-extension://abc/popup.html" };
const web = { url: "https://gloss.space/settings", frameId: 0 };
const article = { url: "https://evil.example/", frameId: 0 };

describe("isAllowedSender", () => {
	test("only our own pages may read the token or sign out", () => {
		for (const type of ["GET_CONVEX_JWT", "SIGN_OUT"] as const) {
			expect(isAllowedSender(type, popup, origins)).toBe(true);
			expect(isAllowedSender(type, web, origins)).toBe(false);
			expect(isAllowedSender(type, article, origins)).toBe(false);
		}
	});

	test("only the web app's top frame may hand over a session", () => {
		const allowed = (sender: object) =>
			isAllowedSender("SYNC_SESSION", sender, origins);
		expect(allowed(web)).toBe(true);
		expect(allowed({ ...web, frameId: 4 })).toBe(false);
		expect(allowed({ url: "https://gloss.space.evil.example/" })).toBe(false);
		expect(allowed({ url: "http://gloss.space/" })).toBe(false);
		expect(allowed({})).toBe(false);
	});

	test("only our own pages may start a Curius connection", () => {
		expect(isAllowedSender("CURIUS_START", web, origins)).toBe(true);
		for (const url of ["https://curius.app/", "https://evil.example/"]) {
			const sender = { url, frameId: 0 };
			expect(isAllowedSender("CURIUS_START", sender, origins)).toBe(false);
			expect(isAllowedSender("CURIUS_SEEN", sender, origins)).toBe(false);
		}
	});

	test("a lookalike extension id is not ours", () => {
		const sender = { url: "chrome-extension://abcd/popup.html" };
		expect(isAllowedSender("GET_CONVEX_JWT", sender, origins)).toBe(false);
	});

	test("ordinary messages are open to every page", () => {
		expect(isAllowedSender("LOAD_HIGHLIGHTS", article, origins)).toBe(true);
	});
});
