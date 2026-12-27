/** How highlights are drawn, and where the things beside them go. */

/* oxlint-disable no-await-in-loop -- one page can only do one thing at a time */

import type { Page } from "@playwright/test";

import { readFileSync } from "node:fs";
import path from "node:path";

import type { TestUser } from "../fixtures/backend";

import { api } from "../../convex/_generated/api";
import { addHighlight, befriend, highlightsOn } from "../fixtures/data";
import { articleUrl, expect, signIn, test } from "../fixtures/extension";
import {
	expectHighlights,
	openArticle,
	openHighlight,
	selectText,
} from "../fixtures/highlights";

const FORUM = readFileSync(
	path.join(import.meta.dirname, "../fixtures/pages/forum.html"),
	"utf8"
).replaceAll(/\n\s+/g, " ");
const PASSAGES = [
	"every margin is a promise to the reader",
	"A second opinion came from the binder",
	"Someone else kept a list of every note they had found in a library book. It ran to forty pages",
	"a pencil mark lowers the price and a famous one raises it.",
];

async function openForum(page: Page): Promise<string> {
	const url = articleUrl();
	await page.route(url, (route) =>
		route.fulfill({ contentType: "text/html", body: FORUM })
	);
	return url;
}

const say = (user: TestUser, highlight: { _id: string }, content: string) =>
	user.client.mutation(api.comments.create, {
		highlightId: highlight._id as never,
		content,
	});

/**
 * Every place where something of Gloss's that stays on the page is over a word
 * of it, measured from the words and not from what Gloss knows.
 */
const coveredWords = (page: Page) =>
	page.evaluate(() => {
		const root = document.querySelector("#gloss-root")!.shadowRoot!;
		const ours = [
			...root.querySelectorAll(
				".gloss-marker:not([hidden]), .gloss-indicator-button:not([hidden])"
			),
		].map((element) => ({
			name: `${element.className} ${element.getAttribute("aria-label")}`,
			box: element.getBoundingClientRect(),
		}));
		const covered: string[] = [];
		const walker = document.createTreeWalker(
			document.body,
			NodeFilter.SHOW_TEXT
		);
		const range = document.createRange();
		while (walker.nextNode()) {
			const text = walker.currentNode as Text;
			if (!text.data.trim() || !text.parentElement?.checkVisibility()) continue;
			range.selectNodeContents(text);
			for (const word of range.getClientRects()) {
				for (const { name, box } of ours) {
					if (
						word.left < box.right &&
						box.left < word.right &&
						word.top < box.bottom &&
						box.top < word.bottom
					) {
						covered.push(`${name} covers "${text.data.trim().slice(0, 40)}"`);
					}
				}
			}
		}
		return { covered, shown: ours.length };
	});

/** Names of what is painted over a text, such as "friend-3-a". */
const stylesOf = (page: Page, text: string) =>
	page.evaluate(
		(wanted) =>
			[...CSS.highlights]
				.filter(([, ranges]) =>
					[...ranges].some((range) => String(range) === wanted)
				)
				.map(([name]) => name.replace("gloss-", "")),
		text
	);

test("markers and counts never cover the page's words", async ({
	context,
	page,
	newUser,
}) => {
	const [ada, ben, cleo] = await Promise.all(
		["Ada", "Ben", "Cleo"].map((name) => newUser(name))
	);
	if (!ada || !ben || !cleo) throw new Error("No users");
	await Promise.all([
		befriend(ada, ben),
		befriend(ada, cleo),
		befriend(ben, cleo),
	]);
	await signIn(context, ada);
	const url = await openForum(page);
	const [first, second, third] = await Promise.all([
		addHighlight(ben, url, PASSAGES[0]!, "friends"),
		addHighlight(cleo, url, PASSAGES[1]!, "friends"),
		addHighlight(ada, url, PASSAGES[2]!, "friends"),
		addHighlight(ben, url, PASSAGES[3]!, "friends"),
	]);
	await say(ben, first, "A promise that is rarely kept, if you ask me.");
	await say(cleo, first, "Kept by some.");
	await say(ada, second, "The binder is right.");
	await say(ben, third, "Where is that list now?");
	await openArticle(page, url);
	await expectHighlights(page, PASSAGES);

	const check = async () => {
		for (const width of [1440, 1200, 1000, 820, 600, 390, 360]) {
			await page.setViewportSize({ width, height: 700 });
			for (const top of [0, 60, 135, 400]) {
				await page.evaluate((y) => window.scrollTo(0, y), top);
				await page.waitForTimeout(400);
				const { covered, shown } = await coveredWords(page);
				expect(covered, `at ${width}px, scrolled ${top}px`).toEqual([]);
				expect(shown, `at ${width}px`).toBeGreaterThan(0);
			}
		}
	};
	await check();
	await page.setViewportSize({ width: 1440, height: 700 });
	await page.getByRole("button", { name: "4 comments on this page" }).click();
	await page.getByRole("switch", { name: "Show comments beside" }).check();
	await page.keyboard.press("Escape");
	await check();
});

test("the toolbar says who will see a highlight, and can change it", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await ada.client.mutation(api.users.updateSettings, {
		highlightsVisibility: "public",
	});
	await signIn(context, ada);
	const url = await openForum(page);
	await openArticle(page, url);
	const toolbar = page.getByRole("toolbar", { name: "Gloss" });
	const audience = toolbar.getByRole("combobox", {
		name: "Who can see this highlight",
	});
	const highlight = toolbar.getByRole("button", { name: "Highlight" });

	await selectText(page, PASSAGES[0]!);
	await expect(audience).toHaveValue("public");
	await expect(audience.locator("option")).toHaveText([
		"Only me",
		"Gloss friends",
		"Anyone",
	]);
	// Pressing the menu must not lose the selection that it is about.
	await audience.click();
	await page.keyboard.press("Escape");
	await expect(toolbar).toBeVisible();
	await audience.selectOption("Only me");
	await highlight.click();
	await expectHighlights(page, [PASSAGES[0]!]);

	// The choice was for that one only.
	await selectText(page, PASSAGES[1]!);
	await expect(audience).toHaveValue("public");
	await highlight.click();
	await expectHighlights(page, PASSAGES.slice(0, 2));
	const saved = await highlightsOn(ada, url);
	expect(
		new Map(saved.map(({ text, visibility }) => [text, visibility]))
	).toEqual(
		new Map([
			[PASSAGES[0], "private"],
			[PASSAGES[1], "public"],
		])
	);
});

test("the toolbar stays in the window and off the selected words", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await signIn(context, ada);
	await openArticle(page, await openForum(page));
	const toolbar = page.getByRole("toolbar", { name: "Gloss" });
	for (const width of [1200, 360]) {
		await page.setViewportSize({ width, height: 640 });
		for (const text of PASSAGES) {
			// Near the top, in the middle, and against the bottom.
			for (const block of ["start", "center", "end"] as const) {
				await page.mouse.click(2, 300);
				await expect(toolbar).toHaveCount(0);
				await page.evaluate(
					([wanted, at]) => {
						const walker = document.createTreeWalker(document.body, 4);
						while (walker.nextNode()) {
							const node = walker.currentNode as Text;
							const start = node.data.indexOf(wanted);
							if (start < 0) continue;
							node.parentElement!.scrollIntoView({ block: at });
							getSelection()!.setBaseAndExtent(
								node,
								start,
								node,
								start + wanted.length
							);
						}
					},
					[text, block] as const
				);
				await expect(toolbar).toBeVisible();
				await expect(toolbar).toHaveCSS("opacity", "1");
				await expect(
					toolbar.getByRole("combobox").locator("option:checked")
				).toHaveText("Gloss friends");
				const { box, lines } = await page.evaluate(() => {
					const root = document.querySelector("#gloss-root")!.shadowRoot!;
					const plain = ({ left, top, right, bottom }: DOMRect) => ({
						left,
						top,
						right,
						bottom,
					});
					return {
						box: plain(
							root
								.querySelector("#gloss-selection-popover")!
								.getBoundingClientRect()
						),
						lines: [...getSelection()!.getRangeAt(0).getClientRects()].map(
							plain
						),
					};
				});
				const where = `${text.slice(0, 20)} at ${width}px, ${block}`;
				expect(box.left, where).toBeGreaterThanOrEqual(0);
				expect(box.right, where).toBeLessThanOrEqual(width);
				expect(box.top, where).toBeGreaterThanOrEqual(0);
				expect(box.bottom, where).toBeLessThanOrEqual(640);
				const isOver = lines.some(
					(line) =>
						line.left < box.right &&
						box.left < line.right &&
						line.top < box.bottom &&
						box.top < line.bottom
				);
				expect(isOver, where).toBe(false);
			}
		}
	}
});

test("friends who marked the same words get a line each", async ({
	context,
	page,
	newUser,
}) => {
	const [ada, ben, cleo, dan] = await Promise.all(
		["Ada", "Ben", "Cleo", "Dan"].map((name) => newUser(name))
	);
	if (!ada || !ben || !cleo || !dan) throw new Error("No users");
	await Promise.all([ben, cleo, dan].map((user) => befriend(ada, user)));
	await signIn(context, ada);
	const url = await openForum(page);
	const [, text] = PASSAGES as [string, string];
	for (const user of [ben, cleo, dan, ada]) {
		await addHighlight(user, url, text, "friends");
	}
	await openArticle(page, url);
	await expectHighlights(page, [text, text, text, text]);

	const styles = (await stylesOf(page, text)).toSorted();
	expect(styles).toEqual([
		expect.stringMatching(/^friend-\d-[ab]$/),
		expect.stringMatching(/^friend-\d-[ab]$/),
		"friend-more",
		"own",
	]);
	const [one, other] = styles.map((style) => style.split("-"));
	expect(one?.[1]).not.toBe(other?.[1]);
	expect([one?.[2], other?.[2]].toSorted()).toEqual(["a", "b"]);
	// All three are named beside it, also the one without a line.
	await expect(page.getByRole("button", { name: /^Highlight by/ })).toHaveCount(
		3
	);
});

test("on a phone, a thread leaves its passage and reply box in view", async ({
	context,
	page,
	newUser,
}) => {
	const [ada, ben] = await Promise.all([newUser("Ada"), newUser("Ben")]);
	await befriend(ada, ben);
	await signIn(context, ada);
	const url = await openForum(page);
	for (const text of PASSAGES) {
		const highlight = await addHighlight(ben, url, text, "friends");
		await say(ben, highlight, "One. ".repeat(60));
		await say(ada, highlight, "Two. ".repeat(60));
	}
	await page.setViewportSize({ width: 360, height: 640 });
	await openArticle(page, url);
	await expectHighlights(page, PASSAGES);
	// The last one ends the page, so there is nothing below to scroll to.
	for (const text of PASSAGES) {
		const panel = await openHighlight(page, text);
		const layout = () =>
			page.evaluate((wanted) => {
				const range = [...CSS.highlights]
					.flatMap(([, ranges]) => [...ranges])
					.find((item) => String(item) === wanted) as Range;
				const root = document.querySelector("#gloss-root")!.shadowRoot!;
				const box = (selector: string) =>
					root.querySelector(selector)!.getBoundingClientRect();
				const last = [...range.getClientRects()].at(-1)!;
				return {
					lastLineInView: last.top >= 0 && last.bottom <= innerHeight,
					threadIsBelow: box("#gloss-comment-panel").top >= last.bottom,
					replyInView: box("textarea").bottom <= innerHeight,
				};
			}, text);
		await expect.poll(layout, text).toEqual({
			lastLineInView: true,
			threadIsBelow: true,
			replyInView: true,
		});
		await page.keyboard.press("Escape");
		await expect(panel).toHaveCount(0);
	}
});

test("focus is drawn for the keyboard and not for the mouse", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await signIn(context, ada);
	const url = await openForum(page);
	await addHighlight(ada, url, PASSAGES[0]!, "friends");
	await openArticle(page, url);
	const outline = (name: string) =>
		page
			.getByRole("button", { name })
			.evaluate((element) => getComputedStyle(element).outlineStyle);

	const panel = await openHighlight(page, PASSAGES[0]!);
	await panel.getByRole("button", { name: "Delete highlight" }).click();
	await expect(panel.getByRole("button", { name: /^Confirm/ })).toBeFocused();
	expect(await outline("Confirm: delete highlight")).toBe("none");
	await panel.getByRole("button", { name: "Close" }).click();

	const entry = page.getByRole("button", { name: "1 highlight on this page" });
	await entry.focus();
	await page.keyboard.press("Enter");
	await page.getByRole("button", { name: new RegExp(PASSAGES[0]!) }).focus();
	await page.keyboard.press("Enter");
	await expect(panel).toBeFocused();
	for (const name of ["Delete highlight", "Close"]) {
		await page.keyboard.press("Tab");
		await expect(page.getByRole("button", { name })).toBeFocused();
		expect(await outline(name)).toBe("solid");
	}
	await page.keyboard.press("Enter");
	await expect(panel).toHaveCount(0);
	await expect(entry).toBeFocused();
});
