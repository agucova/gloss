/**
 * Reading and using highlights on a page.
 *
 * The extension paints highlights through the CSS Custom Highlight API, so
 * there are no elements to query: ranges are read from `CSS.highlights`, and
 * clicks go to where a range is drawn.
 */

import { expect, type Locator, type Page } from "@playwright/test";

const SAVED = "^gloss-(own|friend-\\d+(-[ab])?|friend-more)$";

/** Open a page and wait until the extension has loaded its highlights. */
export async function openArticle(page: Page, url: string): Promise<void> {
	await page.goto(url);
	await waitForGloss(page);
}

export async function waitForGloss(page: Page): Promise<void> {
	await expect(page.locator("#gloss-root[data-ready]")).toBeAttached();
}

/** Texts currently highlighted, excluding ones that are not saved yet. */
export async function highlightedTexts(page: Page): Promise<string[]> {
	return await page.evaluate((pattern) => {
		const texts: string[] = [];
		for (const [name, ranges] of CSS.highlights) {
			if (!new RegExp(pattern).test(name)) continue;
			for (const range of ranges) texts.push(range.toString());
		}
		return texts.toSorted();
	}, SAVED);
}

export async function expectHighlights(
	page: Page,
	texts: string[]
): Promise<void> {
	await expect.poll(() => highlightedTexts(page)).toEqual(texts.toSorted());
}

/** Select `text`, which must sit in one text node, by dragging the mouse. */
export async function selectText(page: Page, text: string): Promise<void> {
	const { start, end } = await page.evaluate((wanted) => {
		// Not from `document.body`, which some test pages hide.
		const walker = document.createTreeWalker(document, NodeFilter.SHOW_TEXT);
		while (walker.nextNode()) {
			const node = walker.currentNode;
			if (!node.parentElement?.getClientRects().length) continue;
			const index = node.textContent?.indexOf(wanted) ?? -1;
			if (index < 0) continue;
			node.parentElement?.scrollIntoView({ block: "center" });
			const edge = (offset: number) => {
				const range = document.createRange();
				range.setStart(node, offset);
				range.collapse(true);
				const { x, y, height } = range.getBoundingClientRect();
				return { x, y: y + height / 2 };
			};
			return { start: edge(index), end: edge(index + wanted.length) };
		}
		throw new Error(`No text node contains "${wanted}"`);
	}, text);

	await page.mouse.move(start.x, start.y);
	await page.mouse.down();
	await page.mouse.move(end.x, end.y, { steps: 5 });
	await page.mouse.up();
}

/** Select `text` and highlight it through the popover. */
export async function createHighlight(page: Page, text: string): Promise<void> {
	await selectText(page, text);
	await page.getByRole("button", { name: "Highlight", exact: true }).click();
	await expect.poll(() => highlightedTexts(page)).toContain(text);
}

/** Click a highlight and return the panel it opens. */
export async function openHighlight(
	page: Page,
	text: string
): Promise<Locator> {
	await expect.poll(() => highlightedTexts(page)).toContain(text);
	const point = await page.evaluate(
		({ pattern, wanted }) => {
			for (const [name, ranges] of CSS.highlights) {
				if (!new RegExp(pattern).test(name)) continue;
				for (const range of ranges) {
					if (!(range instanceof Range) || range.toString() !== wanted) {
						continue;
					}
					range.startContainer.parentElement?.scrollIntoView({
						block: "center",
					});
					const rect = range.getClientRects()[0];
					if (rect) {
						return {
							x: rect.x + Math.min(rect.width / 2, 40),
							y: rect.y + rect.height / 2,
						};
					}
				}
			}
			throw new Error(`"${wanted}" is not drawn on the page`);
		},
		{ pattern: SAVED, wanted: text }
	);
	await page.mouse.click(point.x, point.y);
	const panel = page.getByRole("dialog", { name: /^Highlight by/ });
	await expect(panel).toBeVisible();
	return panel;
}
