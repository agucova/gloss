/**
 * Settings changed on the web reach pages that are already open, without a
 * reload. Turning Curius off matters most: nothing may go there afterwards.
 */

import type { BrowserContext, Page } from "@playwright/test";

import { api } from "../../convex/_generated/api";
import { WEB_URL } from "../fixtures/backend";
import { connectCurius, curius } from "../fixtures/curius";
import { addHighlight, befriend } from "../fixtures/data";
import { articleUrl, expect, signIn, test } from "../fixtures/extension";
import {
	createHighlight,
	expectHighlights,
	openArticle,
	openHighlight,
} from "../fixtures/highlights";

const PASSAGE = "Knowledge workers often";
const IN_GLOSS = ["Only me", "Gloss friends", "Anyone"];
const WITH_CURIUS = [
	"Only me",
	"Gloss friends",
	"Friends and Curius",
	"Anyone",
	"Anyone, and on Curius",
];

async function openSettings(context: BrowserContext) {
	const settings = await context.newPage();
	await settings.goto(`${WEB_URL}/settings`);
	return settings.getByRole("switch", {
		name: "New saves also go to Curius",
	});
}

const choices = (panel: Awaited<ReturnType<typeof openHighlight>>) =>
	panel
		.getByRole("combobox", { name: "Who can see this highlight" })
		.locator("option");

/** Highlight in a page that was open all along, soon after the change. */
async function highlightSoon(page: Page) {
	await page.waitForTimeout(1500);
	await createHighlight(page, PASSAGE);
	return await openHighlight(page, PASSAGE);
}

test("turning Curius on reaches an open page", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await connectCurius(ada, {
		savingToCurius: true,
		sendNewSaves: false,
		timings: { graceMs: 0 },
	});
	await signIn(context, ada);
	const url = articleUrl();
	await openArticle(page, url);
	const sending = await openSettings(context);
	await expect(sending).not.toBeChecked();

	await sending.click();
	await expect(sending).toBeChecked();
	await expect(choices(await highlightSoon(page))).toHaveText(WITH_CURIUS);
	await expect
		.poll(async () => JSON.stringify((await curius(ada)).writes))
		.toContain(url);
});

test("turning Curius off reaches an open page", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await connectCurius(ada, {
		savingToCurius: true,
		sendNewSaves: true,
		timings: { graceMs: 0 },
	});
	await signIn(context, ada);
	await openArticle(page, articleUrl());
	const sending = await openSettings(context);
	await expect(sending).toBeChecked();

	await sending.click();
	await expect(sending).not.toBeChecked();
	await expect(choices(await highlightSoon(page))).toHaveText(IN_GLOSS);
	const { page: saved } = await ada.client.query(api.highlights.listMine, {
		paginationOpts: { numItems: 5, cursor: null },
	});
	expect(saved).toHaveLength(1);
	expect(saved[0]?.toCurius ?? false).toBe(false);

	// Even a page that hasn't heard yet can't get anything sent.
	const late = await ada.client.mutation(api.bookmarks.create, {
		url: "https://example.com/late",
		toCurius: true,
	});
	expect(late?.toCurius ?? false).toBe(false);
	expect((await curius(ada)).writes).toEqual([]);
});

test("choosing whose highlights to see updates an open page", async ({
	context,
	page,
	newUser,
}) => {
	const [ada, ben] = await Promise.all([newUser("Ada"), newUser("Ben")]);
	await befriend(ada, ben);
	const url = articleUrl();
	await addHighlight(ben, url, PASSAGE, "friends");
	await signIn(context, ada);
	await openArticle(page, url);
	await expectHighlights(page, [PASSAGE]);
	await openSettings(context);

	// As from another device: only the open web app can pass this on.
	await ada.client.mutation(api.users.updateSettings, {
		highlightDisplayFilter: "me",
	});
	await expectHighlights(page, []);
	await ada.client.mutation(api.users.updateSettings, {
		highlightDisplayFilter: "friends",
	});
	await expectHighlights(page, [PASSAGE]);
});
