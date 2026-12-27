import { describe, expect, test } from "bun:test";

import { classifyPage } from "./current-page";

describe("classifyPage", () => {
	test("names the site of an ordinary page", () => {
		expect(classifyPage("https://www.example.com/a")).toEqual({
			kind: "web",
			domain: "example.com",
			scriptable: true,
		});
	});

	test("never treats internal pages as sites", () => {
		for (const url of [
			"chrome-extension://hkbgoegikcjdlbffdclhgeppefbekjpo/newtab.html",
			"chrome://settings/",
			"about:blank",
			"file:///tmp/a.pdf",
			"http://192.168.1.1/",
			"",
			undefined,
		]) {
			expect(classifyPage(url)).toEqual({ kind: "unsupported" });
		}
	});

	test("extension stores can be saved but not highlighted", () => {
		expect(classifyPage("https://chromewebstore.google.com/x")).toMatchObject({
			kind: "web",
			scriptable: false,
		});
	});
});
