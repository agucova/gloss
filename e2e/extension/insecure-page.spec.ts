/**
 * Everything a reader does on a page, on one served over plain http.
 *
 * Browsers withhold some features there, such as `crypto.randomUUID`, from
 * content scripts too. They treat localhost as secure, so it can't stand in.
 */

import { randomUUID } from "node:crypto";

import { api } from "../../convex/_generated/api";
import { highlightsOn } from "../fixtures/data";
import { expect, signIn, test } from "../fixtures/extension";
import {
	createHighlight,
	expectHighlights,
	openArticle,
	openHighlight,
	selectText,
} from "../fixtures/highlights";

const TEXT = "Plain pages are still worth reading";
const OTHER = "and some never moved to https";
const BODY = `<!doctype html><title>Old page</title><main style="padding: 200px">
	<p>${TEXT}.</p><p>Many are old, ${OTHER}.</p></main>`;

test("reading on a page without https: highlight, comment, share, delete, save", async ({
	context,
	page,
	extensionId,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await signIn(context, ada);
	const url = `http://old.e2e.example.com/${randomUUID()}`;
	await context.route(url, (route) =>
		route.fulfill({ contentType: "text/html", body: BODY })
	);
	await openArticle(page, url);
	expect(await page.evaluate(() => isSecureContext)).toBe(false);

	await createHighlight(page, TEXT);
	await expect.poll(() => highlightsOn(ada, url)).toHaveLength(1);

	const panel = await openHighlight(page, TEXT);
	await panel
		.getByRole("textbox", { name: "Write a comment" })
		.fill("A thought.");
	await page.keyboard.press("ControlOrMeta+Enter");
	await expect(panel.getByRole("article")).toContainText("A thought.");
	const [saved] = await highlightsOn(ada, url);
	await expect
		.poll(async () =>
			(
				await ada.client.query(api.comments.getForHighlight, {
					highlightId: saved!._id,
				})
			).map(({ content }) => content)
		)
		.toEqual(["A thought."]);

	const audience = panel.getByRole("combobox", {
		name: "Who can see this highlight",
	});
	for (const [label, visibility] of [
		["Only me", "private"],
		["Anyone", "public"],
	] as const) {
		await audience.selectOption(label);
		await expect
			.poll(async () => (await highlightsOn(ada, url))[0]?.visibility)
			.toBe(visibility);
	}

	await panel.getByRole("button", { name: "Delete highlight" }).click();
	await panel.getByRole("button", { name: /^Confirm/ }).click();
	await expectHighlights(page, []);
	await expect.poll(() => highlightsOn(ada, url)).toEqual([]);

	// Commenting on a selection saves the highlight and the comment together.
	await selectText(page, OTHER);
	await page.getByRole("button", { name: "Comment", exact: true }).click();
	await page.keyboard.type("Noted at once");
	await page.keyboard.press("ControlOrMeta+Enter");
	await expect(
		page.getByRole("dialog", { name: "Highlight by you" }).getByRole("article")
	).toContainText("Noted at once");

	const popup = await context.newPage();
	await popup.goto(`chrome-extension://${extensionId}/popup.html`);
	await expect(popup.getByText("Saved.", { exact: true })).toBeVisible();
	await expect
		.poll(() => ada.client.query(api.bookmarks.checkUrl, { url }))
		.toMatchObject({ title: "Old page" });
});
