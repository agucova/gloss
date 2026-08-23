import { afterEach, describe, expect, it } from "bun:test";

import type { Highlight } from "../types";

import { anchor } from "../anchor";
import { HighlightManager } from "../manager";
import { fromCuriusPosition } from "../types";
import { buildTextIndex, getTextOffset } from "../utils/text";

function setDOM(html: string): Element {
	document.body.innerHTML = html;
	return document.body;
}

function makeHighlight(id: string, text: string): Highlight {
	return {
		id,
		selector: {
			quote: fromCuriusPosition({
				rawHighlight: text,
				leftContext: "",
				rightContext: "",
			}),
		},
	};
}

afterEach(() => {
	document.body.innerHTML = "";
});

describe("HighlightManager.add — idempotency", () => {
	it("replacing a highlight with the same ID leaves exactly one overlay", () => {
		const root = setDOM("<p>Repeating the same highlight twice in a row.</p>");
		const manager = new HighlightManager({ root });

		const h = makeHighlight("dup-1", "same highlight");

		const first = manager.add(h);
		expect(first).not.toBeNull();
		expect(document.querySelectorAll("mark").length).toBe(1);

		const second = manager.add(h);
		expect(second).not.toBeNull();
		// The old <mark> must have been cleaned up before the new one was installed.
		expect(document.querySelectorAll("mark").length).toBe(1);
	});

	it("replacing with a different selector for the same ID updates the DOM", () => {
		const root = setDOM(
			"<p>The first target phrase and also the second target phrase.</p>"
		);
		const manager = new HighlightManager({ root });

		const first = makeHighlight("same-id", "first target");
		const second = makeHighlight("same-id", "second target");

		manager.add(first);
		expect(document.querySelectorAll("mark")[0]?.textContent).toBe(
			"first target"
		);

		manager.add(second);
		const marks = document.querySelectorAll("mark");
		expect(marks.length).toBe(1);
		expect(marks[0]?.textContent).toBe("second target");
	});

	it("two different IDs both render without interfering", () => {
		const root = setDOM("<p>Alpha content then Beta content.</p>");
		const manager = new HighlightManager({ root });

		manager.add(makeHighlight("a", "Alpha"));
		manager.add(makeHighlight("b", "Beta"));

		expect(document.querySelectorAll("mark").length).toBe(2);
	});
});

describe("HighlightManager.refresh — detached highlights", () => {
	it("demotes a highlight torn out of the DOM and recovers it later", () => {
		const root = setDOM(
			"<div id='article'><p>Hydration rewrites this paragraph wholesale.</p></div>"
		);
		const manager = new HighlightManager({ root });

		manager.add(makeHighlight("h1", "rewrites this paragraph"));
		expect(manager.get("h1")).toBeDefined();
		expect(document.querySelectorAll("mark").length).toBe(1);

		// A framework swaps the article out while it renders: our <mark>
		// elements leave the document, but the manager still holds them.
		const article = document.getElementById("article") as HTMLElement;
		article.innerHTML = "<p>Loading…</p>";
		expect(document.querySelectorAll("mark").length).toBe(0);

		manager.refresh();
		expect(manager.get("h1")).toBeUndefined();
		expect(manager.getOrphanedIds()).toContain("h1");

		// The real content lands on a later tick and the highlight returns.
		article.innerHTML = "<p>Hydration rewrites this paragraph wholesale.</p>";
		manager.refresh();

		expect(manager.getOrphanedIds()).not.toContain("h1");
		expect(manager.get("h1")).toBeDefined();

		const marks = document.querySelectorAll("mark");
		expect(marks.length).toBe(1);
		expect(marks[0]?.textContent).toBe("rewrites this paragraph");
	});

	it("leaves an attached highlight's elements untouched", () => {
		const root = setDOM("<p>Nothing here moves between ticks.</p>");
		const manager = new HighlightManager({ root });

		manager.add(makeHighlight("stable", "moves between"));
		const before = document.querySelector("mark");

		manager.refresh();

		// The same element, not a rebuilt one: refresh must not churn the DOM
		// (and with it, event listeners and selection) on a quiet page.
		expect(document.querySelector("mark")).toBe(before);
		expect(manager.getOrphanedIds()).toEqual([]);
	});

	it("recovers automatically from a re-render while observing", async () => {
		const root = setDOM(
			"<div id='article'><p>Content that survives a re-render.</p></div>"
		);
		const manager = new HighlightManager({ root, debounceMs: 0 });
		manager.observe();

		manager.add(makeHighlight("h1", "survives a re-render"));
		expect(document.querySelectorAll("mark").length).toBe(1);

		const article = document.getElementById("article") as HTMLElement;
		article.innerHTML = "<p>Content that survives a re-render.</p>";
		expect(document.querySelectorAll("mark").length).toBe(0);

		// The mutation observer's tick does the work; nobody calls refresh().
		await new Promise((resolve) => setTimeout(resolve, 50));

		expect(document.querySelectorAll("mark").length).toBe(1);
		expect(manager.get("h1")).toBeDefined();

		manager.destroy();
	});
});

describe("anchoring against a shared text index", () => {
	it("anchors identically whether the index is shared or built per call", () => {
		const root = setDOM(
			`<article>
				<p>The first insight arrives early in the piece.</p>
				<p>A second insight follows, restating the first insight in weaker form.</p>
				<p>The third insight closes the argument.</p>
			</article>`
		);

		const quotes = [
			"first insight arrives",
			"second insight follows",
			"third insight closes",
		];
		const shared = buildTextIndex(root);

		// Absolute offsets, not just the matched string: "first insight" occurs
		// twice, so this pins the comparison to the same occurrence.
		const offsetOf = (range: Range) =>
			getTextOffset(root, range.startContainer, range.startOffset);

		for (const quote of quotes) {
			const { selector } = makeHighlight("probe", quote);
			const withShared = anchor(selector, { root, textIndex: shared });
			const withInternal = anchor(selector, { root });

			expect(withShared).not.toBeNull();
			expect(withInternal).not.toBeNull();
			expect(withShared!.method).toBe(withInternal!.method);
			expect(withShared!.confidence).toBe(withInternal!.confidence);
			expect(withShared!.range.toString()).toBe(withInternal!.range.toString());
			expect(offsetOf(withShared!.range)).toBe(offsetOf(withInternal!.range));
		}
	});

	it("searches the supplied index rather than the live DOM", () => {
		const root = setDOM("<p>Ratified in the stale snapshot.</p>");
		const stale = buildTextIndex(root);

		// The text the snapshot describes is gone from the page.
		setDOM("<p>Completely different words appear here now.</p>");

		const { selector } = makeHighlight("probe", "stale snapshot");

		// Which is why an index belongs to one sweep: callers must rebuild it
		// whenever page content changes, not cache it across DOM updates.
		expect(anchor(selector, { root })).toBeNull();
		expect(anchor(selector, { root, textIndex: stale })).not.toBeNull();
	});

	it("recovers every orphan in one sweep over a single snapshot", () => {
		const root = setDOM(
			"<div id='shell'><p>Placeholder while the article loads.</p></div>"
		);
		const manager = new HighlightManager({ root });

		const quotes = ["first insight", "second insight", "third insight"];
		for (const [index, quote] of quotes.entries()) {
			expect(manager.add(makeHighlight(`h${index}`, quote))).toBeNull();
		}
		expect(manager.getOrphanedIds().length).toBe(3);

		const shell = document.getElementById("shell") as HTMLElement;
		shell.innerHTML =
			"<p>The first insight, then the second insight, and finally the third insight.</p>";

		// One sweep, one snapshot: each install splits text nodes, so this also
		// checks that the snapshot stays valid as earlier orphans are restored.
		manager.refresh();

		expect(manager.getOrphanedIds()).toEqual([]);
		const marks = Array.from(document.querySelectorAll("mark"));
		expect(marks.map((mark) => mark.textContent)).toEqual(quotes);
	});
});
