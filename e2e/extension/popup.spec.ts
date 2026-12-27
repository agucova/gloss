import type { BrowserContext, Page } from "@playwright/test";

import { api } from "../../convex/_generated/api";
import { addHighlight, befriend } from "../fixtures/data";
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

const audienceShown = (popup: Page) =>
	popup
		.getByRole("combobox", { name: "Who can see it" })
		.locator("option:checked");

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

test("opening the popup saves the page, once, and Undo takes it back", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await signIn(context, ada);
	const url = articleUrl();
	await openArticle(page, url);
	const saved = () => ada.client.query(api.bookmarks.checkUrl, { url });
	await ada.client.mutation(api.users.updateSettings, {
		bookmarksVisibility: "friends",
	});

	let popup = await openPopup(context);
	await expect(popup.getByText("Saved.", { exact: true })).toBeVisible();
	const audience = popup.getByRole("combobox", { name: "Who can see it" });
	await expect(audience.locator("option:checked")).toHaveText("Gloss friends");
	await expect(popup.getByText(/^Only you can see this/)).toBeVisible();
	await expect
		.poll(async () => (await saved())?.held?.visibility)
		.toBe("friends");

	await popup.getByRole("button", { name: "Undo" }).click();
	await expect(popup.getByRole("button", { name: "Save page" })).toBeFocused();
	await expect(popup.getByText("Not saved.")).toBeVisible();
	await expect.poll(saved).toBeNull();

	// Taking it back is final until asked again.
	await audience.selectOption({ label: "Only me" });
	await popup.getByRole("button", { name: "Save page" }).click();
	await expect(popup.getByText("Saved.", { exact: true })).toBeVisible();
	await expect.poll(async () => (await saved())?.visibility).toBe("private");
	const first = await saved();
	await popup.close();

	popup = await openPopup(context);
	await expect(popup.getByText("Saved today.")).toBeVisible();
	await expect(popup.getByRole("button", { name: "Undo" })).toHaveCount(0);
	await expect(audienceShown(popup)).toHaveText("Only me");
	expect((await saved())?._id).toBe(first?._id);
});

test("friends see a page saved by opening the popup only after 30 seconds", async ({
	context,
	page,
	newUser,
}) => {
	test.setTimeout(90_000);
	const [ada, ben] = await Promise.all([newUser("Ada"), newUser("Ben")]);
	await befriend(ada, ben);
	await ada.client.mutation(api.users.updateSettings, {
		bookmarksVisibility: "friends",
	});
	await signIn(context, ada);
	const url = articleUrl();
	await openArticle(page, url);
	const me = await ada.client.query(api.users.getMe, {});
	if (!me) throw new Error("Not signed in");
	const benSees = async () => {
		const { page: items } = await ben.client.query(api.users.getUserBookmarks, {
			userId: me._id,
			paginationOpts: { numItems: 10, cursor: null },
		});
		return items.map((item) => item.url);
	};

	const popup = await openPopup(context);
	const line = popup.getByText(/^Only you can see this/);
	await expect(line).toBeVisible();
	await expect(audienceShown(popup)).toHaveText("Gloss friends");
	expect(await benSees()).toEqual([]);
	await expect(line).toHaveCount(0, { timeout: 40_000 });
	await expect.poll(benSees).toEqual([url]);
	await expect(audienceShown(popup)).toHaveText("Gloss friends");
});

test("a saved page is tagged, and deleted with a way back", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await signIn(context, ada);
	const url = articleUrl();
	await openArticle(page, url);
	const tags = async () =>
		(await ada.client.query(api.bookmarks.checkUrl, { url }))?.tags
			.map((tag) => tag.name)
			.toSorted();

	const popup = await openPopup(context);
	const field = popup.getByRole("textbox", { name: "Add a tag" });
	await field.fill("epistemics");
	await field.press("Enter");
	await expect(
		popup.getByRole("button", { name: "Remove tag epistemics" })
	).toBeVisible();
	const readLater = popup.getByRole("button", { name: "Read later" });
	await readLater.click();
	await expect(readLater).toHaveAttribute("aria-pressed", "true");
	await expect.poll(tags).toEqual(["epistemics", "to-read"]);

	await popup.reload();
	await expect(readLater).toHaveAttribute("aria-pressed", "true");
	await popup.getByRole("button", { name: "Delete" }).click();
	await expect(popup.getByText("Deleted from Gloss.")).toBeVisible();
	await expect.poll(tags).toBeUndefined();
	await popup.getByRole("button", { name: "Save page" }).click();
	await expect.poll(tags).toEqual(["epistemics", "to-read"]);
});

test("nothing is saved where Gloss is off, even once it is turned on", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await signIn(context, ada);
	const url = articleUrl();
	await openArticle(page, url);
	const saved = () => ada.client.query(api.bookmarks.checkUrl, { url });

	const popup = await openPopup(context);
	const toggle = popup.getByRole("switch", { name: "Gloss on this site" });
	await expect(popup.getByText("Saved.", { exact: true })).toBeVisible();
	await toggle.click();
	// What opening it did can still be undone.
	await popup.getByRole("button", { name: "Undo" }).click();
	await expect(popup.getByRole("button", { name: "Save page" })).toBeVisible();
	await popup.reload();
	await expect(toggle).not.toBeChecked();
	await expect(popup.getByRole("button", { name: "Save page" })).toHaveCount(0);

	await toggle.click();
	await expect(popup.getByRole("button", { name: "Save page" })).toBeEnabled();
	expect(await saved()).toBeNull();
});

test("signing in with the popup open saves nothing", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	const url = articleUrl();
	await openArticle(page, url);
	const popup = await openPopup(context);
	await expect(popup.getByRole("button", { name: "Sign in" })).toBeVisible();
	await signIn(context, ada);
	// The web app hands its session over.
	const web = await context.newPage();
	await web.goto("/settings");
	await expect(popup.getByRole("button", { name: "Save page" })).toBeEnabled();
	expect(await ada.client.query(api.bookmarks.checkUrl, { url })).toBeNull();
});

test("a page on a private network is saved only when asked, for you alone", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await signIn(context, ada);
	const url = "http://intranet.corp/plans";
	await context.route(url, (route) =>
		route.fulfill({ contentType: "text/html", body: "<title>Plans</title>" })
	);
	await page.goto(url);
	const saved = () => ada.client.query(api.bookmarks.checkUrl, { url });

	const popup = await openPopup(context);
	const save = popup.getByRole("button", { name: "Save page" });
	await expect(save).toBeEnabled();
	await expect(audienceShown(popup)).toHaveText("Only me");
	await expect(
		popup.getByText("Gloss doesn't check pages on private networks.")
	).toBeVisible();
	expect(await saved()).toBeNull();
	await save.click();
	await expect(popup.getByText("Saved.", { exact: true })).toBeVisible();
	expect((await saved())?.visibility).toBe("private");
});

test("friends who were here are named, and shown on the page", async ({
	context,
	page,
	newUser,
}) => {
	const [ada, ben] = await Promise.all([newUser("Ada"), newUser("Ben")]);
	await befriend(ada, ben);
	const url = articleUrl();
	await addHighlight(ben, url, "Knowledge workers often", "friends");
	await signIn(context, ada);
	await openArticle(page, url);
	await expectHighlights(page, ["Knowledge workers often"]);
	const popup = await openPopup(context);
	const here = popup.getByRole("region", { name: "On this page" });
	await expect(here).toContainText(`${ben.name} has highlights here.`);
	await expect(here.getByRole("button", { name: "Show them" })).toBeVisible();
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
			.getByText("You have 1 highlight here.")
	).toBeVisible();
	await toggle.click();
	await expect(toggle).not.toBeChecked();
	await page.reload();
	await expectHighlights(page, []);

	await toggle.click();
	await expect(toggle).toBeChecked();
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
	await expect(home.getByRole("navigation", { name: "Main" })).toBeVisible();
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
