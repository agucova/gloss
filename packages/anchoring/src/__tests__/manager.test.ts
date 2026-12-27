import { afterEach, describe, expect, it } from "bun:test";

import type { AnnotationSelector, Highlight } from "../types";

import { HighlightManager, type HighlightManagerOptions } from "../manager";
import { painted, quote, setDOM } from "./dom";

const SETTLE_MS = 30;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let manager: HighlightManager;
function create(options: HighlightManagerOptions = {}): HighlightManager {
	manager = new HighlightManager({ settleMs: SETTLE_MS, ...options });
	return manager;
}

function highlight(
	id: string,
	selector: string | AnnotationSelector,
	style = "own"
): Highlight {
	return {
		id,
		style,
		selector: typeof selector === "string" ? quote(selector) : selector,
	};
}

afterEach(() => {
	manager.destroy();
	document.body.innerHTML = "";
});

describe("painting", () => {
	it("leaves the page's DOM alone", () => {
		const html = "<p>One <b>highlighted</b> phrase.</p>";
		const root = setDOM(html);
		create().load([highlight("a", "highlighted phrase")]);
		expect(painted("own")).toEqual(["highlighted phrase"]);
		expect(root.innerHTML).toBe(html);
		manager.clear();
		expect(painted("own")).toEqual([]);
		expect(root.innerHTML).toBe(html);
	});

	it("paints a highlight loaded twice once", () => {
		setDOM("<p>Loaded again and again.</p>");
		create().load([highlight("a", "again and")]);
		manager.load([highlight("a", "again and")]);
		expect(painted("own")).toEqual(["again and"]);
	});

	it("keeps overlapping highlights independent", () => {
		setDOM("<p>one two three four</p>");
		create().load([
			highlight("a", "one two three"),
			highlight("b", "two three four", "friend-1"),
		]);
		manager.remove("a");
		expect(painted("own")).toEqual([]);
		expect(painted("friend-1")).toEqual(["two three four"]);
	});

	it("renames and restyles in place, carrying emphasis along", () => {
		setDOM("<p>Saved in a moment.</p>");
		create().load([highlight("local", "in a", "pending")]);
		manager.setEmphasis("active", "local");
		manager.update("local", highlight("server", "in a"));
		expect(manager.get("local")).toBeUndefined();
		expect(painted("pending")).toEqual([]);
		expect(painted("own")).toEqual(["in a"]);
		expect(painted("active")).toEqual(["in a"]);
		manager.setEmphasis("active", null);
		expect(painted("active")).toEqual([]);
	});
});

describe("following the page", () => {
	it("repaints in a new style without reporting a change", () => {
		setDOM("<p>Drawn on another line.</p>");
		let changes = 0;
		create({ onChange: () => changes++ }).load([
			highlight("a", "on another", "friend-more"),
		]);
		changes = 0;
		manager.setStyle("a", "friend-1-b");
		expect(painted("friend-more")).toEqual([]);
		expect(painted("friend-1-b")).toEqual(["on another"]);
		expect(changes).toBe(0);
		manager.remove("a");
		expect(painted("friend-1-b")).toEqual([]);
	});

	it("can emphasize some highlights in a style of their own", () => {
		setDOM("<p>Mine and yours.</p>");
		create().load([
			{ ...highlight("mine", "Mine"), emphasisSuffix: "own" },
			highlight("yours", "yours", "friend-1-a"),
		]);
		manager.setEmphasis("hover", "mine");
		expect(painted("hover-own")).toEqual(["Mine"]);
		expect(painted("hover")).toEqual([]);
		manager.setEmphasis("hover", "yours");
		expect(painted("hover-own")).toEqual([]);
		expect(painted("hover")).toEqual(["yours"]);
		manager.setEmphasis("hover", null);
		expect(painted("hover")).toEqual([]);
	});

	it("restores a re-rendered highlight before the next frame", async () => {
		setDOM("<main><p>Text that hydration replaces.</p></main>");
		create().load([highlight("a", "hydration replaces")]);
		manager.observe();
		await wait(160);
		document.querySelector("main")!.innerHTML =
			"<p>Text that hydration replaces.</p>";
		// Mutation observers run as microtasks: no timer has fired yet.
		await Promise.resolve();
		await Promise.resolve();
		expect(painted("own")).toEqual(["hydration replaces"]);
	});

	it("restores a highlight whose text node was rewritten", async () => {
		setDOM("<p>Rewritten with the same words.</p>");
		create().load([highlight("a", "the same")]);
		manager.observe();
		document.querySelector("p")!.firstChild!.textContent =
			"Rewritten with the same words.";
		await wait(200);
		expect(painted("own")).toEqual(["the same"]);
	});

	it("places a highlight when its text finally loads", async () => {
		setDOM("<main>Loading…</main>");
		create().load([highlight("a", "arrives late")]);
		manager.observe();
		await wait(SETTLE_MS * 2);
		expect(manager.getUnplaced().map(({ id }) => id)).toEqual(["a"]);
		document.querySelector("main")!.innerHTML =
			"<p>The article arrives late.</p>";
		await wait(200);
		expect(painted("own")).toEqual(["arrives late"]);
		expect(manager.getUnplaced()).toEqual([]);
	});

	it("moves from a poor match to the right one when it appears", async () => {
		setDOM("<nav>Important ideas in brief</nav><main></main>");
		const selector = quote(
			"Important ideas in brief",
			"Here are the ",
			": one"
		);
		create().load([highlight("a", selector)]);
		manager.observe();
		expect(painted("own")).toEqual([]);
		await wait(SETTLE_MS * 2);
		expect(manager.get("a")?.range.startContainer.parentElement?.tagName).toBe(
			"NAV"
		);
		document.querySelector("main")!.innerHTML =
			"<p>Here are the Important ideas in brief: one.</p>";
		await wait(250);
		expect(manager.get("a")?.range.startContainer.parentElement?.tagName).toBe(
			"P"
		);
		expect(painted("own")).toHaveLength(1);
	});

	it("keeps healing while the page never stops changing", async () => {
		setDOM("<aside></aside><main></main>");
		create().load([highlight("a", "eventually here")]);
		manager.observe();
		const ticker = setInterval(() => {
			document.querySelector("aside")!.textContent = String(Math.random());
		}, 10);
		document.querySelector("main")!.innerHTML = "<p>It is eventually here.</p>";
		await wait(400);
		clearInterval(ticker);
		expect(painted("own")).toEqual(["eventually here"]);
	});

	it("survives document.body being replaced", async () => {
		setDOM("<p>Carried across a body swap.</p>");
		create().load([highlight("a", "body swap")]);
		manager.observe();
		const body = document.createElement("body");
		body.innerHTML = "<div><p>Carried across a body swap.</p></div>";
		document.body.replaceWith(body);
		await wait(200);
		expect(painted("own")).toEqual(["body swap"]);
	});
});
