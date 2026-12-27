import { describe, expect, test } from "bun:test";

import { classifyPage, savesOnOpen } from "./current-page";

describe("classifyPage", () => {
	test("names the site of an ordinary page", () => {
		expect(classifyPage("https://www.example.com/a")).toEqual({
			kind: "web",
			domain: "example.com",
			scriptable: true,
			isPrivate: false,
		});
	});

	test("never treats internal pages as sites", () => {
		for (const url of [
			"chrome-extension://hkbgoegikcjdlbffdclhgeppefbekjpo/newtab.html",
			"chrome://settings/",
			"about:blank",
			"file:///tmp/a.pdf",
			"https://ada:secret@example.com/",
			"",
			undefined,
		]) {
			expect(classifyPage(url)).toEqual({ kind: "unsupported" });
		}
	});

	test("private networks can be saved, but Gloss doesn't run there", () => {
		for (const url of [
			"http://localhost:3000/a",
			"http://192.168.1.1/",
			"https://wiki.corp/",
		]) {
			expect(classifyPage(url)).toMatchObject({
				kind: "web",
				scriptable: false,
				isPrivate: true,
			});
		}
	});

	test("extension stores can be saved but not highlighted", () => {
		expect(classifyPage("https://chromewebstore.google.com/x")).toMatchObject({
			kind: "web",
			scriptable: false,
		});
	});
});

describe("savesOnOpen", () => {
	const page = { isPrivate: false, incognito: false, enabled: true };
	const open = { signedIn: true, offline: false, page };

	test("saves an ordinary page", () => {
		expect(savesOnOpen(open)).toBe(true);
	});

	test("never saves by itself in these cases", () => {
		for (const change of [
			{ signedIn: false },
			{ offline: true },
			{ page: null },
			{ page: { ...page, incognito: true } },
			{ page: { ...page, isPrivate: true } },
			{ page: { ...page, enabled: false } },
		]) {
			expect(savesOnOpen({ ...open, ...change })).toBe(false);
		}
	});
});
