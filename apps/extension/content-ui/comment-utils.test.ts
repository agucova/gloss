import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { afterAll, beforeAll, describe, expect, it } from "bun:test";

// escapeHtml round-trips through a detached element, so these need a DOM.
// Registering before the dynamic import keeps the module from capturing a
// document that does not exist yet.
beforeAll(() => {
	GlobalRegistrator.register({ url: "https://example.test/" });
});
afterAll(async () => {
	await GlobalRegistrator.unregister();
});

const { renderMarkdown, safeLinkHref } = await import("./comment-utils");

describe("safeLinkHref", () => {
	it("accepts the schemes a comment may legitimately link to", () => {
		expect(safeLinkHref("https://example.com/a")).toBe("https://example.com/a");
		expect(safeLinkHref("http://example.com/")).toBe("http://example.com/");
		expect(safeLinkHref("mailto:a@example.com")).toBe("mailto:a@example.com");
	});

	it("refuses schemes that execute", () => {
		for (const url of [
			"javascript:alert(1)",
			"JavaScript:alert(1)",
			"  javascript:alert(1)  ",
			"java\tscript:alert(1)",
			"data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==",
			"vbscript:msgbox(1)",
		]) {
			expect(safeLinkHref(url)).toBeNull();
		}
	});

	it("refuses relative and protocol-relative urls", () => {
		// The comment renders inside an arbitrary third-party page, so these
		// would resolve against whatever site the reader is on.
		expect(safeLinkHref("/admin")).toBeNull();
		expect(safeLinkHref("//evil.example")).toBeNull();
		expect(safeLinkHref("not a url")).toBeNull();
	});
});

describe("renderMarkdown", () => {
	it("renders a safe link", () => {
		const html = renderMarkdown("see [docs](https://example.com/x)");
		expect(html).toContain('href="https://example.com/x"');
		expect(html).toContain('rel="noopener noreferrer"');
	});

	it("does not emit an executable href for a javascript: link", () => {
		const html = renderMarkdown(
			"[click me](javascript:alert(document.cookie))"
		);
		expect(html).not.toContain("<a");
		expect(html.toLowerCase()).not.toContain('href="javascript');
	});

	it("escapes markup in comment text", () => {
		const html = renderMarkdown('<img src=x onerror="alert(1)">');
		expect(html).not.toContain("<img");
		expect(html).toContain("&lt;img");
	});

	it("escapes markup in a link label", () => {
		const html = renderMarkdown(
			"[<img src=x onerror=alert(1)>](https://a.example)"
		);
		expect(html).not.toContain("<img");
	});

	it("still renders bold, code and mentions", () => {
		expect(renderMarkdown("**b**")).toContain("<strong>b</strong>");
		expect(renderMarkdown("`c`")).toContain("<code>c</code>");
		expect(renderMarkdown("@alice")).toContain("gloss-mention");
	});
});
