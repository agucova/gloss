/** Highlights on pages that make it hard to keep them in place. */

import type { BrowserContext, Page } from "@playwright/test";

import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToString } from "react-dom/server";

import type { TestUser } from "../fixtures/backend";

import { addHighlight } from "../fixtures/data";
import { expect, launchBrowser, test as base } from "../fixtures/extension";
import {
	createHighlight,
	expectHighlights,
	highlightedTexts,
	openArticle,
	openHighlight,
	waitForGloss,
} from "../fixtures/highlights";
import { App } from "../fixtures/pages/react-app";

const pagesDir = path.join(
	path.dirname(fileURLToPath(import.meta.url)),
	"../fixtures/pages"
);
const ORIGIN = "https://hostile.e2e.example.com";
/** An unused path per test, so pages never share highlights. */
const newPath = () => `${ORIGIN}/${randomUUID()}`;

const test = base.extend<{
	reader: TestUser;
	serve: (file: string, headers?: Record<string, string>) => Promise<void>;
}>({
	reader: async ({ newUser }, use) => {
		await use(await newUser("Reader"));
	},
	context: async ({ reader }, use) => {
		const context: BrowserContext = await launchBrowser(reader);
		await use(context);
		await context.close();
	},
	serve: async ({ context }, use) => {
		await use(async (file, headers = {}) => {
			const body = readFileSync(path.join(pagesDir, file), "utf-8");
			await context.route(`${ORIGIN}/**`, (route) =>
				route.fulfill({ contentType: "text/html", headers, body })
			);
		});
	},
});

/** Select from `start` to the end of `end`, then highlight it. */
async function highlightAcross(
	page: Page,
	container: string,
	start: string,
	end: string
): Promise<string> {
	const text = await page.locator(container).evaluate(
		(element, [from, to]) => {
			element.scrollIntoView({ block: "center" });
			const range = document.createRange();
			const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
			let started = false;
			while (walker.nextNode()) {
				const node = walker.currentNode as Text;
				const at = started ? -1 : node.data.indexOf(from!);
				if (at !== -1) {
					range.setStart(node, at);
					started = true;
				}
				const until = started ? node.data.indexOf(to!) : -1;
				if (until !== -1) {
					range.setEnd(node, until + to!.length);
					break;
				}
			}
			const selection = getSelection()!;
			selection.removeAllRanges();
			selection.addRange(range);
			return range.toString();
		},
		[start, end]
	);
	await page.getByRole("button", { name: "Highlight", exact: true }).click();
	await expect.poll(() => highlightedTexts(page)).toContain(text);
	return text;
}

/** Record every frame in which fewer than `count` highlights are painted. */
async function watchForFlicker(page: Page, count: number): Promise<void> {
	await page.evaluate((expected) => {
		const state = { frames: 0, missing: 0 };
		Object.assign(window, { flicker: state });
		const check = () => {
			let painted = 0;
			for (const [name, ranges] of CSS.highlights) {
				if (!name.startsWith("gloss-")) continue;
				for (const range of ranges) if (range.toString()) painted++;
			}
			state.frames++;
			if (painted < expected) state.missing++;
			requestAnimationFrame(check);
		};
		requestAnimationFrame(check);
	}, count);
}

const flicker = (page: Page) =>
	page.evaluate(
		() =>
			(window as unknown as { flicker: { frames: number; missing: number } })
				.flicker
	);

test("React hydrates and re-renders under a highlight without errors", async ({
	context,
	page,
	reader,
}) => {
	const script = execFileSync(
		"bun",
		[
			"build",
			path.join(pagesDir, "react-app.tsx"),
			"--target=browser",
			"--format=iife",
			"--define=process.env.NODE_ENV='development'",
		],
		{ encoding: "utf-8", maxBuffer: 1e8 }
	).replaceAll("</script", "<\\/script");
	const marker = "/*bundle*/";
	const html = `<!doctype html>${renderToString(createElement(App, { script: marker }))}`;
	const url = newPath();
	await context.route(url, (route) =>
		route.fulfill({
			contentType: "text/html",
			body: html.replace(marker, () => script),
		})
	);
	const texts = ["thinking can keep up", "counts to 0 as you read"];
	for (const text of texts) await addHighlight(reader, url, text, "friends");

	await openArticle(page, url);
	await expectHighlights(page, texts);
	await watchForFlicker(page, 2);

	await page.evaluate(() =>
		(window as unknown as { hydrate: () => void }).hydrate()
	);
	await page.locator("#remount").click();
	await page.locator("#remount").click();
	await expectHighlights(page, texts);

	expect(
		await page.evaluate(
			() => (window as unknown as { reactErrors: string[] }).reactErrors
		)
	).toEqual([]);
	expect((await flicker(page)).missing).toBe(0);

	// The text itself changed, so the highlight follows it approximately.
	await page.locator("#update").click();
	await expectHighlights(page, [
		"thinking can keep up",
		"counts to 1 as you read",
	]);
});

test("highlights hold still while the page never does", async ({
	page,
	reader,
	serve,
}) => {
	await serve("live.html");
	const url = newPath();
	await addHighlight(reader, url, "Post number 3 says", "friends");
	await addHighlight(reader, url, "Post number 40 says", "friends");
	await openArticle(page, url);
	await expectHighlights(page, ["Post number 3 says"]);
	await watchForFlicker(page, 1);

	await page.evaluate(() => {
		const live = window as unknown as {
			churn: () => void;
			appendPosts: (from: number, to: number) => void;
		};
		live.churn();
		live.appendPosts(5, 60);
	});
	await expectHighlights(page, ["Post number 3 says", "Post number 40 says"]);
	await page.waitForTimeout(1000);
	const { frames, missing } = await flicker(page);
	expect(frames).toBeGreaterThan(20);
	expect(missing).toBe(0);
});

test("client-side navigation swaps highlights and never mixes them", async ({
	page,
	reader,
	serve,
}) => {
	await serve("live.html");
	const base = newPath();
	await addHighlight(reader, `${base}/one`, "rivers and their", "friends");
	await addHighlight(reader, `${base}/two`, "mountains and their", "friends");
	await openArticle(page, `${base}/one`);
	await expectHighlights(page, ["rivers and their"]);

	const go = (name: string) =>
		page.evaluate(
			(to) => (window as unknown as { go: (name: string) => void }).go(to),
			name
		);
	await go("two");
	await expectHighlights(page, ["mountains and their"]);
	await page.goBack();
	// Leaving at once again: the slower first answer must not land here.
	await go("two");
	await go("one");
	await expectHighlights(page, ["rivers and their"]);
	await page.waitForTimeout(1500);
	await expectHighlights(page, ["rivers and their"]);
});

test("selections across markup come back exactly after a reload", async ({
	page,
	serve,
}) => {
	await serve("structures.html");
	await openArticle(page, newPath());
	const before = await page.locator("body").innerHTML();
	const texts = [
		await highlightAcross(page, "#inline", "with", "link"),
		await highlightAcross(page, "#list", "item", "Third"),
		await highlightAcross(page, "#code", "answer = 42", "return"),
		await highlightAcross(page, "#table", "12", "South"),
		await highlightAcross(page, "#overlap", "long line that two", "two"),
		await highlightAcross(page, "#overlap", "that two readers", "readers"),
	];
	// The page's own DOM is untouched.
	expect(await page.locator("body").innerHTML()).toBe(before);

	await page.reload();
	await waitForGloss(page);
	await expectHighlights(page, texts);
});

test("the third of three identical lines stays the highlighted one", async ({
	page,
	serve,
}) => {
	await serve("structures.html");
	await openArticle(page, newPath());
	const line = "The same refrain returns.";
	await highlightAcross(page, "#repeats p:nth-of-type(3)", "The same", line);
	await page.reload();
	await waitForGloss(page);
	await expectHighlights(page, [line]);
	const position = await page.evaluate(() => {
		const [range] = CSS.highlights.get("gloss-own")!;
		const paragraph = (range as Range).startContainer.parentElement!;
		return [...paragraph.parentElement!.children].indexOf(paragraph);
	});
	expect(position).toBe(2);
});

test("an essay with footnotes keeps every highlight at any width", async ({
	page,
	serve,
}) => {
	await serve("essay.html");
	const url = newPath();
	const wide = { width: 1280, height: 800 };
	const narrow = { width: 700, height: 800 };
	await page.setViewportSize(wide);
	await openArticle(page, `${url}#fn2`);

	/** Painted text and whether all of it can be seen, in page order. */
	const painted = () =>
		page.evaluate(() =>
			[...(CSS.highlights.get("gloss-own") ?? [])]
				.map((range) => range as Range)
				.toSorted((a, b) => a.compareBoundaryPoints(Range.START_TO_START, b))
				.map((range) => ({
					text: range.toString().replace(/\s+/g, " "),
					in: range.startContainer.parentElement!.closest("[id]")!.id,
					visible: range.getClientRects().length > 0,
				}))
		);
	const select = async (container: string, from: string, to: string) => {
		const count = (await painted()).length;
		await page.locator(container).evaluate(
			(element, [start, end]) => {
				element.scrollIntoView({ block: "center" });
				const range = document.createRange();
				const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
				const find = (text: string) => {
					while (walker.nextNode()) {
						const node = walker.currentNode as Text;
						const at = node.data.indexOf(text);
						if (at !== -1) return { node, at };
					}
					throw new Error(`No text "${text}"`);
				};
				const first = find(start!);
				range.setStart(first.node, first.at);
				walker.currentNode = first.node.previousSibling ?? element;
				const last = find(end!);
				range.setEnd(last.node, last.at + end!.length);
				getSelection()!.removeAllRanges();
				getSelection()!.addRange(range);
			},
			[from, to]
		);
		await page.getByRole("button", { name: "Highlight", exact: true }).click();
		await expect
			.poll(async () => (await painted()).length)
			.toBeGreaterThan(count);
	};
	// Across a footnote marker, whose margin copy must stay unpainted.
	await select("#lead", "list of dates", "turns into an");
	await select("#lead", "argument", "earlier selves");
	// The same words also occur in the paragraph above.
	await select("#second", "What was planted matters less", "matters less");
	await select("#tools", "survives rain", "A notebook");
	await select("#quoted", "failures first", "failures first");
	// The same words also occur in the margin.
	await select("#fn2", "a wet page forgives", "a wet page forgives");
	await select("main", "successes will be", "A borrowed log");

	const expected = await painted();
	expect(expected.every(({ visible }) => visible)).toBe(true);
	expect(expected.map(({ text }) => text).join(" ")).not.toMatch(/weather|Ink/);
	expect(expected.filter(({ in: id }) => id === "second")).toHaveLength(1);
	expect(expected.filter(({ in: id }) => id === "fn2")).toHaveLength(1);

	for (const [size, address] of [
		[wide, url],
		[narrow, url],
		[narrow, `${url}#fn1`],
	] as const) {
		await page.setViewportSize(size);
		await page.goto("about:blank");
		await openArticle(page, address);
		await expect.poll(painted).toEqual(expected);
	}
	await page.locator("#fnref2").click();
	await page.goBack();
	await page.waitForTimeout(700);
	expect(await painted()).toEqual(expected);
});

test("a note in the margin can be highlighted", async ({ page, serve }) => {
	await serve("essay.html");
	await page.setViewportSize({ width: 1280, height: 800 });
	await openArticle(page, newPath());
	const text = await highlightAcross(
		page,
		"#lead .margin-note",
		"first entries",
		"weather"
	);
	const inMargin = () =>
		page.evaluate(() => {
			const [range] = CSS.highlights.get("gloss-own") ?? [];
			const element = (range as Range | undefined)?.startContainer
				.parentElement;
			return element && Boolean(element.closest(".margin-note"));
		});
	expect(await inMargin()).toBe(true);
	await page.reload();
	await expectHighlights(page, [text]);
	expect(await inMargin()).toBe(true);

	// Without margins, the same words are highlighted in the footnote.
	await page.setViewportSize({ width: 700, height: 800 });
	await page.reload();
	await expectHighlights(page, [text]);
	expect(await inMargin()).toBe(false);
});

test("text in an open shadow tree can be highlighted and reopened", async ({
	page,
	serve,
}) => {
	await serve("structures.html");
	await openArticle(page, newPath());
	await page.locator("#shadow").scrollIntoViewIfNeeded();
	const box = (await page.locator("#shadow").boundingBox())!;
	const y = box.y + box.height / 2;
	await page.mouse.move(box.x + 1, y);
	await page.mouse.down();
	await page.mouse.move(box.x + 150, y, { steps: 5 });
	await page.mouse.up();
	await page.getByRole("button", { name: "Highlight", exact: true }).click();
	await expect.poll(() => highlightedTexts(page)).toHaveLength(1);
	const [text] = await highlightedTexts(page);
	expect(text).toMatch(/^A paragraph/);

	await page.reload();
	await waitForGloss(page);
	await expectHighlights(page, [text!]);
	await openHighlight(page, text!);
});

test("nothing is offered for text in fields", async ({ page, serve }) => {
	await serve("structures.html");
	await openArticle(page, newPath());
	for (const field of ["#editable", "#field", "#input"]) {
		await page.locator(field).dblclick();
		await page.waitForTimeout(500);
		await expect(page.getByRole("toolbar", { name: "Gloss" })).toHaveCount(0);
	}
});

test("works under the strictest content security policy", async ({
	page,
	serve,
}) => {
	const violations: string[] = [];
	page.on("console", (message) => {
		if (/Content Security Policy|TrustedHTML/.test(message.text())) {
			violations.push(message.text());
		}
	});
	await serve("structures.html", {
		"content-security-policy":
			"default-src 'none'; require-trusted-types-for 'script'; trusted-types 'none'",
	});
	await openArticle(page, newPath());
	// The page's own inline style and script are blocked; ours must not be.
	violations.length = 0;
	const text = "One long line";
	await createHighlight(page, text);
	const color = await page
		.locator("#overlap")
		.evaluate(
			(element) =>
				getComputedStyle(element, "::highlight(gloss-own)").backgroundColor
		);
	expect(color).not.toBe("rgba(0, 0, 0, 0)");
	const panel = await openHighlight(page, text);
	await panel.getByRole("textbox", { name: "Write a comment" }).fill("Noted.");
	await page.keyboard.press("ControlOrMeta+Enter");
	await expect(panel.getByRole("article")).toContainText("Noted.");
	expect(violations).toEqual([]);
});

test("the page's styles and shortcuts do not reach the interface", async ({
	page,
	serve,
}) => {
	await serve("aggressive.html");
	await openArticle(page, newPath());
	const text = "still worth marking";
	await createHighlight(page, text);
	const panel = await openHighlight(page, text);
	expect(
		await panel.evaluate((element) => {
			const { fontSize, textTransform, filter } = getComputedStyle(element);
			return { fontSize, textTransform, filter };
		})
	).toEqual({ fontSize: "14.5px", textTransform: "none", filter: "none" });

	await panel.getByRole("textbox", { name: "Write a comment" }).click();
	await page.keyboard.type("typed freely");
	await expect(panel.getByRole("textbox")).toHaveValue("typed freely");
	expect(
		await page.evaluate(
			() => (window as unknown as { shortcuts: string[] }).shortcuts
		)
	).toEqual([]);
});

test("a header covering a highlight takes the click", async ({
	page,
	serve,
}) => {
	await serve("aggressive.html");
	await openArticle(page, newPath());
	const text = "still worth marking";
	await createHighlight(page, text);
	await page.addStyleTag({ content: "main { padding-top: 0 !important }" });
	await page.mouse.click(400, 20);
	await expect(page.getByRole("dialog")).toHaveCount(0);
});
