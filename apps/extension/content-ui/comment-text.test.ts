import { describe, expect, it } from "bun:test";

import {
	collectMentions,
	parseCommentText,
	safeLinkHref,
	type TextToken,
} from "./comment-text";

function links(tokens: TextToken[]): string[] {
	return tokens.flatMap((token) => {
		if (token.type === "link") return [token.href];
		return "children" in token ? links(token.children) : [];
	});
}

describe("safeLinkHref", () => {
	it("accepts web and mail links", () => {
		expect(safeLinkHref("https://example.com/a")).toBe("https://example.com/a");
		expect(safeLinkHref("mailto:a@example.com")).toBe("mailto:a@example.com");
	});

	it.each([
		"javascript:alert(1)",
		"  JavaScript:alert(1)",
		"java\tscript:alert(1)",
		"data:text/html;base64,PHNjcmlwdD4=",
		"vbscript:msgbox(1)",
		"/admin",
		"//evil.example",
		"not a url",
	])("refuses %p", (url) => {
		expect(safeLinkHref(url)).toBeNull();
	});
});

describe("parseCommentText", () => {
	it("keeps markup in a note as plain text", () => {
		const source = '<img src=x onerror="alert(1)">';
		expect(parseCommentText(source)).toEqual([{ type: "text", text: source }]);
	});

	it("does not link an executable URL", () => {
		const source = "[click](javascript:alert)";
		expect(parseCommentText(source)).toEqual([{ type: "text", text: source }]);
	});

	it("parses emphasis, code and labelled links", () => {
		expect(parseCommentText("**b** *i* `c*c*` [d](https://e.com/f)")).toEqual([
			{ type: "strong", children: [{ type: "text", text: "b" }] },
			{ type: "text", text: " " },
			{ type: "em", children: [{ type: "text", text: "i" }] },
			{ type: "text", text: " " },
			{ type: "code", text: "c*c*" },
			{ type: "text", text: " " },
			{
				type: "link",
				href: "https://e.com/f",
				children: [{ type: "text", text: "d" }],
			},
		]);
	});

	it("links bare URLs without their trailing punctuation", () => {
		expect(links(parseCommentText("See https://a.com/x_(y)/z."))).toEqual([
			"https://a.com/x_(y)/z",
		]);
	});

	it("leaves an @ inside a URL alone", () => {
		expect(links(parseCommentText("https://x.com/@ann", ["ann"]))).toEqual([
			"https://x.com/@ann",
		]);
	});

	it("marks whole names of mentioned people only", () => {
		const tokens = parseCommentText("@Ann Lee and @Ann, not @Bob", [
			"Ann",
			"Ann Lee",
		]);
		expect(
			tokens.flatMap((token) => (token.type === "mention" ? token.text : []))
		).toEqual(["@Ann Lee", "@Ann"]);
	});
});

it("collects only people whose mention is still in the text", () => {
	const picked = new Map([
		["Ann Lee", "1"],
		["Bob", "2"],
	]);
	expect(collectMentions("ask @Ann Lee", picked)).toEqual(["1"]);
});
