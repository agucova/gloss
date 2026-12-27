/**
 * Conditions that real pages have and ordinary test pages don't. A reader can
 * highlight, and finds the highlight again after a reload.
 */

import { randomUUID } from "node:crypto";

import { highlightsOn } from "../fixtures/data";
import { expect, signIn, test } from "../fixtures/extension";
import {
	createHighlight,
	expectHighlights,
	openArticle,
	openHighlight,
	waitForGloss,
} from "../fixtures/highlights";

const TEXT = "A sentence worth keeping";
const main = (text = TEXT) =>
	`<main style="padding: 200px"><p>Before. ${text}. After.</p></main>`;

/** Replace what pages, their libraries and polyfills are known to replace. */
const REPLACED = `<script>
	const broken = () => { throw new Error("replaced by the page"); };
	for (const [owner, names] of [
		[crypto, ["randomUUID", "getRandomValues"]],
		[window, ["fetch", "WebSocket", "MutationObserver", "ResizeObserver",
			"IntersectionObserver", "requestIdleCallback", "structuredClone"]],
		[Element.prototype, ["attachShadow", "closest", "matches", "append", "remove"]],
		[Array.prototype, ["at", "flat", "findLast"]],
		[Storage.prototype, ["getItem", "setItem"]],
	]) for (const name of names) {
		Object.defineProperty(owner, name, { value: broken, configurable: true });
	}
	// Prototype.js did this to every array, and JSON.stringify obeys it.
	Object.defineProperty(Array.prototype, "toJSON", { value: () => "broken" });
</script>`;

/** Names of elements that hide the document's own properties and methods. */
const CLOBBERED = [
	"body",
	"head",
	"documentElement",
	"title",
	"activeElement",
	"createElement",
	"querySelector",
	"addEventListener",
	"getSelection",
]
	.map((name) => `<form name="${name}"></form><img name="${name}" alt="">`)
	.join("");

const PAGES: Record<
	string,
	{ body: string; contentType?: string; headers?: Record<string, string> }
> = {
	"replaces built-in functions": {
		body: `<!doctype html><title>Page</title>${REPLACED}${main()}`,
	},
	"hides the document's properties behind named elements": {
		body: `<!doctype html><title>Page</title>${main()}${CLOBBERED}`,
	},
	"is sandboxed by its own policy": {
		body: `<!doctype html><title>Page</title>${main()}`,
		headers: { "content-security-policy": "sandbox allow-scripts" },
	},
	"is XHTML": {
		contentType: "application/xhtml+xml",
		body: `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Page</title></head><body>${main()}</body></html>`,
	},
	"is plain text": {
		contentType: "text/plain",
		body: `\n\n\n\n\n\n\n\n        Before. ${TEXT}. After.`,
	},
	"has no doctype": { body: `<title>Page</title>${main()}` },
	"holds other pages in frames": {
		body: `<!doctype html><title>Page</title>${main()}
			<iframe srcdoc="<p>Something else, framed.</p>"></iframe>
			<iframe src="https://frame.e2e.example.com/"></iframe>`,
	},
};
for (const [
	name,
	{ body, contentType = "text/html", headers },
] of Object.entries(PAGES)) {
	test(`highlights work on a page that ${name}`, async ({
		context,
		page,
		newUser,
	}) => {
		const ada = await newUser("Ada");
		await signIn(context, ada);
		await context.route("https://frame.e2e.example.com/", (route) =>
			route.fulfill({ contentType: "text/html", body: main("Framed") })
		);
		const url = `https://odd.e2e.example.com/${randomUUID()}`;
		await context.route(url, (route) =>
			route.fulfill({ contentType, body, headers })
		);
		await openArticle(page, url);
		await createHighlight(page, TEXT);
		await expect
			.poll(async () => (await highlightsOn(ada, url)).map(({ text }) => text))
			.toEqual([TEXT]);

		await page.reload();
		await waitForGloss(page);
		await expectHighlights(page, [TEXT]);
		const panel = await openHighlight(page, TEXT);
		await panel
			.getByRole("textbox", { name: "Write a comment" })
			.fill("A thought.");
		await page.keyboard.press("ControlOrMeta+Enter");
		await expect(panel.getByRole("article")).toContainText("A thought.");
	});
}
