/**
 * "Change pages you've already saved" in settings: what it says about Curius,
 * and a change that takes a while. audience.spec.ts covers the basic path.
 */

import type { Page } from "@playwright/test";

import { api } from "../../convex/_generated/api";
import { connectCurius } from "../fixtures/curius";
import { addBookmark } from "../fixtures/data";
import { expect, test } from "../fixtures/web";

const KNOWN = "Copies already on Curius stay there.";
const POSSIBLE = "Copies on Curius, if any, stay there.";

const action = (page: Page) =>
	page.getByRole("button", { name: "Change pages you've already saved" });
const changing = (page: Page) =>
	page.getByRole("button", { name: "Changing your saved pages…" });
const confirmation = (page: Page) => page.getByRole("alertdialog");

async function choose(page: Page, audience: RegExp) {
	await action(page).click();
	await page
		.getByRole("dialog", { name: "Who should see them?" })
		.getByRole("button", { name: audience })
		.click();
	await expect(confirmation(page)).toBeVisible();
}

async function cancel(page: Page) {
	await confirmation(page).getByRole("button", { name: "Cancel" }).click();
	await expect(confirmation(page)).toHaveCount(0);
}

test("hiding pages mentions Curius only to people who may have copies there", async ({
	newUser,
	signIn,
}) => {
	const [never, connected, imported] = await Promise.all([
		newUser("Ada"),
		newUser("Ben"),
		newUser("Cleo"),
	]);
	const url = "https://example.com/only-on-gloss";
	await Promise.all([
		addBookmark(never, { url, title: "Only on Gloss" }),
		addBookmark(connected, { url, title: "Only on Gloss" }),
		connectCurius(connected),
		connectCurius(imported, {
			library: [{ url: "https://example.com/imported", title: "Imported" }],
		}),
	]);

	const neverPage = await signIn(never);
	await neverPage.goto("/settings");
	await choose(neverPage, /^Only me/);
	await expect(confirmation(neverPage)).toContainText("now seen by");
	await expect(confirmation(neverPage)).not.toContainText("Curius");

	const connectedPage = await signIn(connected);
	await connectedPage.goto("/settings");
	await choose(connectedPage, /^Only me/);
	await expect(confirmation(connectedPage)).toContainText(POSSIBLE);

	const importedPage = await signIn(imported);
	await importedPage.goto("/settings");
	await choose(importedPage, /^Only me/);
	await expect(confirmation(importedPage)).toContainText(KNOWN);
	await cancel(importedPage);
	// Nothing is hidden by showing a page to more people.
	await choose(importedPage, /^Anyone/);
	await expect(confirmation(importedPage)).not.toContainText("Curius");
});

test("limiting pages to friends says which ones it reveals", async ({
	newUser,
	signIn,
}) => {
	const ada = await newUser("Ada");
	for (const [title, visibility] of [
		["One", "public"],
		["Two", "public"],
		["Three", "private"],
	] as const) {
		await ada.client.mutation(api.bookmarks.create, {
			url: `https://example.com/${title}`,
			title,
			visibility,
		});
	}
	const page = await signIn(ada);
	await page.goto("/settings");
	await choose(page, /^Friends only/);
	await expect(confirmation(page)).toHaveAccessibleName(
		"Let only your Gloss friends see 3 saved pages?"
	);
	await expect(confirmation(page)).toContainText(
		"2 are now seen by anyone, and 1 only by you."
	);
});

test("a long change shows until it is done, also after leaving settings", async ({
	newUser,
	signIn,
}) => {
	const pages = 540;
	const ada = await newUser("Ada");
	await connectCurius(ada, {
		library: Array.from({ length: pages }, (_, index) => ({
			url: `https://example.com/long/${index}`,
			title: `Page ${index}`,
		})),
	});
	const page = await signIn(ada);
	await page.goto("/settings");
	await choose(page, /^Only me/);
	await confirmation(page)
		.getByRole("button", { name: `Hide ${pages} pages` })
		.click();

	await expect(changing(page)).toBeDisabled();
	await page.getByRole("link", { name: "Friends" }).first().click();
	await expect(page).toHaveURL(/\/friends/);
	await page.goBack();
	// Still going, or just finished: never missing.
	await expect(changing(page).or(action(page))).toBeVisible();

	await expect(action(page)).toBeEnabled({ timeout: 30_000 });
	const counts = await ada.client.query(api.bookmarks.audienceCounts, {});
	expect(counts).toMatchObject({
		changing: false,
		private: { pages },
		friends: { pages: 0 },
		public: { pages: 0 },
	});
});

test("focus returns to the button after cancelling and confirming", async ({
	newUser,
	signIn,
}) => {
	const ada = await newUser("Ada");
	await addBookmark(ada, { url: "https://example.com/a", title: "A" });
	const page = await signIn(ada);
	await page.goto("/settings");
	await choose(page, /^Only me/);
	await cancel(page);
	await expect(action(page)).toBeFocused();
	await choose(page, /^Only me/);
	await confirmation(page).getByRole("button", { name: "Hide 1 page" }).click();
	await expect(confirmation(page)).toHaveCount(0);
	await expect(action(page)).toBeFocused();
});
