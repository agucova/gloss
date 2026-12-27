/**
 * A page that reloads while a deletion is still on its way must not show the
 * highlight again, unless the deletion failed.
 */

import type { BrowserContext, Page } from "@playwright/test";

import { CONVEX_URL } from "../fixtures/backend";
import { addHighlight, highlightsOn } from "../fixtures/data";
import { articleUrl, expect, signIn, test } from "../fixtures/extension";
import {
	expectHighlights,
	highlightedTexts,
	openArticle,
	openHighlight,
} from "../fixtures/highlights";

const PASSAGE = "Knowledge workers often";
const isDeletion = (body: string | null) =>
	body?.includes('"highlights:remove"') ?? false;

async function confirmDelete(page: Page) {
	const panel = await openHighlight(page, PASSAGE);
	await panel.getByRole("button", { name: "Delete highlight" }).click();
	return panel.getByRole("button", { name: "Confirm: delete highlight" });
}

/** Resolves once the next page load has its answer from the server. */
const lookedUp = (context: BrowserContext) =>
	context.waitForEvent("response", (response) =>
		(response.request().postData() ?? "").includes('"highlights:getByUrl"')
	);

/** Hold the first deletion back until told what to do with it. */
async function holdDeletion(context: BrowserContext) {
	const { promise: dropped, resolve: drop } = Promise.withResolvers<void>();
	let held = 0;
	await context.route(`${CONVEX_URL}/**`, async (route) => {
		if (!isDeletion(route.request().postData())) return route.fallback();
		if (held++ > 0) return route.fallback();
		await dropped;
		return route.abort();
	});
	return { held: () => held, drop };
}

test("a deleted highlight stays gone through instant reloads", async ({
	context,
	page,
	newUser,
}) => {
	test.slow();
	const ada = await newUser("Ada");
	await signIn(context, ada);
	for (let round = 0; round < 12; round++) {
		const url = articleUrl();
		await addHighlight(ada, url, PASSAGE, "friends");
		await openArticle(page, url);
		await expectHighlights(page, [PASSAGE]);
		const confirm = await confirmDelete(page);
		const answered = lookedUp(context);
		await confirm.click();
		await page.reload();
		await answered;
		await page.waitForTimeout(300);
		expect(await highlightedTexts(page), `round ${round}`).toEqual([]);
		expect(await highlightsOn(ada, url)).toEqual([]);
	}
});

test("a deletion the server never got is finished by a restarted worker", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await signIn(context, ada);
	const url = articleUrl();
	await addHighlight(ada, url, PASSAGE, "friends");
	await openArticle(page, url);
	const deletion = await holdDeletion(context);
	await (await confirmDelete(page)).click();
	await expect.poll(deletion.held).toBe(1);

	const workers = await context.newPage();
	await workers.goto("chrome://serviceworker-internals");
	await workers.getByRole("button", { name: "Stop" }).first().click();
	await expect(workers.getByText("STOPPED").first()).toBeVisible();
	deletion.drop();
	expect(await highlightsOn(ada, url)).toHaveLength(1);

	const answered = lookedUp(context);
	await page.reload();
	await answered;
	await expectHighlights(page, []);
	expect(await highlightsOn(ada, url)).toEqual([]);
});

test("a highlight whose deletion failed is shown again", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await signIn(context, ada);
	const url = articleUrl();
	await addHighlight(ada, url, PASSAGE, "friends");
	await openArticle(page, url);
	const deletion = await holdDeletion(context);
	await (await confirmDelete(page)).click();
	await expect.poll(deletion.held).toBe(1);
	const reloaded = page.reload();
	deletion.drop();
	await reloaded;
	await expectHighlights(page, [PASSAGE]);
});
