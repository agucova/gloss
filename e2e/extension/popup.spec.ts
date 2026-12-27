import type { BrowserContext, Page } from "@playwright/test";

import { api } from "../../convex/_generated/api";
import {
	articleUrl,
	expect,
	getExtensionId,
	signIn,
	test,
} from "../fixtures/extension";
import {
	createHighlight,
	expectHighlights,
	openArticle,
} from "../fixtures/highlights";

/** The popup opened as a tab acts on the most recently used web page. */
async function openPopup(context: BrowserContext): Promise<Page> {
	const popup = await context.newPage();
	const extensionId = await getExtensionId(context);
	await popup.goto(`chrome-extension://${extensionId}/popup.html`);
	return popup;
}

test("signed-out people are asked to sign in", async ({ context, page }) => {
	await openArticle(page, articleUrl());
	const popup = await openPopup(context);
	await expect(popup.getByRole("button", { name: "Sign in" })).toBeVisible();
	await expect(popup.getByRole("button", { name: "Save page" })).toHaveCount(0);
	await popup.getByRole("button", { name: "Settings" }).click();
	await expect(
		popup.getByRole("button", { name: "Connect Curius" })
	).toHaveCount(0);
});

test("a page is saved, tagged and removed from the popup", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await signIn(context, ada);
	const url = articleUrl();
	await openArticle(page, url);
	const saved = () => ada.client.query(api.bookmarks.checkUrl, { url });

	let popup = await openPopup(context);
	await popup.getByRole("button", { name: "Save page" }).click();
	await expect(popup.getByRole("button", { name: "Saved" })).toBeVisible();
	await popup.getByRole("textbox", { name: "Add a tag" }).fill("epistemics");
	await popup.getByRole("textbox", { name: "Add a tag" }).press("Enter");
	await expect(
		popup.getByRole("button", { name: "Remove tag epistemics" })
	).toBeVisible();
	await popup.getByRole("button", { name: "Read later" }).click();
	await expect
		.poll(async () => (await saved())?.tags.map((tag) => tag.name).toSorted())
		.toEqual(["epistemics", "to-read"]);
	await popup.close();

	popup = await openPopup(context);
	await expect(
		popup.getByRole("button", { name: "Read later" })
	).toHaveAttribute("aria-pressed", "true");
	await popup.getByRole("button", { name: "Saved" }).click();
	await expect(popup.getByRole("button", { name: "Save page" })).toBeVisible();
	await expect.poll(saved).toBeNull();
});

test("read later saves a page that was not saved yet", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await signIn(context, ada);
	const url = articleUrl();
	await openArticle(page, url);
	const popup = await openPopup(context);
	await popup.getByRole("button", { name: "Read later" }).click();
	await expect(popup.getByRole("button", { name: "Saved" })).toBeVisible();
	await expect
		.poll(async () => {
			const later = await ada.client.query(api.bookmarks.listReadLater, {});
			return later.items.map((item) => item.url);
		})
		.toEqual([url]);
});

test("Gloss can be turned off for a site and back on", async ({
	context,
	page,
	newUser,
}) => {
	await signIn(context, await newUser("Ada"));
	const url = articleUrl();
	await openArticle(page, url);
	await createHighlight(page, "Knowledge workers often");

	const popup = await openPopup(context);
	const toggle = popup.getByRole("switch", { name: "Gloss on this site" });
	await expect(
		popup
			.getByRole("region", { name: "On this page" })
			.getByText("Knowledge workers often")
	).toBeVisible();
	await toggle.click();
	await expect(toggle).not.toBeChecked();
	await expect(popup.getByRole("button", { name: "Save page" })).toHaveCount(0);
	await page.reload();
	await expectHighlights(page, []);

	await toggle.click();
	await expect(toggle).toBeChecked();
	await expect(popup.getByRole("button", { name: "Save page" })).toBeVisible();
	await openArticle(page, url);
	await expectHighlights(page, ["Knowledge workers often"]);
});

test("Open Gloss opens the homepage", async ({ context, page, newUser }) => {
	await signIn(context, await newUser("Ada"));
	await openArticle(page, articleUrl());
	const popup = await openPopup(context);
	const [home] = await Promise.all([
		context.waitForEvent("page"),
		popup.getByRole("button", { name: "Open Gloss" }).click(),
	]);
	await expect(home).toHaveURL(/\/newtab\.html$/);
	await expect(
		home.getByRole("heading", { name: "Your highlights" })
	).toBeVisible();
});

test("the Curius connection is offered in settings", async ({
	context,
	page,
	newUser,
}) => {
	await signIn(context, await newUser("Ada"));
	await openArticle(page, articleUrl());
	const popup = await openPopup(context);
	await popup.getByRole("button", { name: "Settings" }).click();
	await expect(
		popup.getByRole("button", { name: "Connect Curius" })
	).toBeVisible();
});
