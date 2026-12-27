/** Who will see a page saved from the popup, and whether it goes to Curius. */

import type { BrowserContext, Page } from "@playwright/test";

import { api } from "../../convex/_generated/api";
import { CONVEX_URL, type TestUser } from "../fixtures/backend";
import { connectCurius, curius, type CuriusSetup } from "../fixtures/curius";
import {
	articleUrl,
	expect,
	getExtensionId,
	signIn,
	test,
} from "../fixtures/extension";
import { openArticle } from "../fixtures/highlights";

type Visibility = "private" | "friends" | "public";
type Setup = CuriusSetup & { sendNewSaves?: boolean };
const SAVING: Setup = {
	savingToCurius: true,
	sendNewSaves: true,
	timings: { graceMs: 0 },
};

/** Open the popup over a new article, as `user`. */
async function openPopup(
	context: BrowserContext,
	user: TestUser,
	{ connect, bookmarks }: { connect?: Setup; bookmarks: Visibility }
): Promise<{ popup: Page; url: string }> {
	if (connect) await connectCurius(user, connect);
	await user.client.mutation(api.users.updateSettings, {
		bookmarksVisibility: bookmarks,
	});
	await signIn(context, user);
	return showPopup(context);
}

async function showPopup(context: BrowserContext) {
	const url = articleUrl();
	const article = await context.newPage();
	await openArticle(article, url);
	const popup = await context.newPage();
	await popup.goto(
		`chrome-extension://${await getExtensionId(context)}/popup.html`
	);
	return { popup, url };
}

const audience = (popup: Page) =>
	popup.getByRole("combobox", { name: "Who can see it" });
const saveButton = (popup: Page) =>
	popup.getByRole("button", { name: "Save page" });
const saved = (popup: Page) => popup.getByRole("button", { name: "Saved" });

async function writtenUrls(user: TestUser) {
	return (await curius(user)).writes.map(({ input }) => input.url);
}

/** Save something that is sent, and return everything written by then. */
async function writtenUpToControl(user: TestUser) {
	const control = "https://example.com/control";
	await user.client.mutation(api.users.updateSettings, {
		bookmarksVisibility: "public",
	});
	await user.client.mutation(api.bookmarks.create, {
		url: control,
		toCurius: true,
	});
	await expect.poll(() => writtenUrls(user)).toContain(control);
	return (await writtenUrls(user)).filter((url) => url !== control);
}

const PLAIN = ["Only me", "Gloss friends", "Anyone"];
const WITH_CURIUS = [
	"Only me",
	"Gloss friends",
	"Friends and Curius",
	"Anyone",
	"Anyone, and on Curius",
];
const chosen = (popup: Page) => audience(popup).locator("option:checked");

/** The audience each saved page was stored with, by address. */
async function storedAudiences(user: TestUser) {
	const { page } = await user.client.query(api.bookmarks.list, {
		paginationOpts: { numItems: 50, cursor: null },
	});
	return Object.fromEntries(
		page.map(({ url, visibility }) => [url, visibility])
	);
}

for (const [bookmarks, withoutCurius, withCurius] of [
	["friends", "Gloss friends", "Friends and Curius"],
	["public", "Anyone", "Anyone, and on Curius"],
] as const) {
	test(`${bookmarks} bookmarks go to Curius unless it is left out`, async ({
		context,
		newUser,
	}) => {
		const ada = await newUser("Ada");
		const { popup, url } = await openPopup(context, ada, {
			connect: SAVING,
			bookmarks,
		});
		await expect(audience(popup).locator("option")).toHaveText(WITH_CURIUS);
		await expect(chosen(popup)).toHaveText(withCurius);
		await saveButton(popup).click();
		await expect(saved(popup)).toBeVisible();
		await expect.poll(() => writtenUrls(ada)).toEqual([url]);

		const second = await showPopup(context);
		await audience(second.popup).selectOption({ label: withoutCurius });
		await saveButton(second.popup).click();
		await expect(saved(second.popup)).toBeVisible();
		expect(await writtenUpToControl(ada)).toEqual([url]);
		expect(await storedAudiences(ada)).toMatchObject({
			[url]: bookmarks,
			[second.url]: bookmarks,
		});
	});
}

test("private bookmarks start at Only me and stay in Gloss", async ({
	context,
	newUser,
}) => {
	const ada = await newUser("Ada");
	const { popup, url } = await openPopup(context, ada, {
		connect: SAVING,
		bookmarks: "private",
	});
	await expect(audience(popup).locator("option")).toHaveText(WITH_CURIUS);
	await expect(chosen(popup)).toHaveText("Only me");
	await saveButton(popup).click();
	await expect(saved(popup)).toBeVisible();
	expect(await writtenUpToControl(ada)).toEqual([]);
	expect(await storedAudiences(ada)).toMatchObject({ [url]: "private" });
});

test("a page saved as Only me is private though the setting is public", async ({
	context,
	newUser,
}) => {
	const ada = await newUser("Ada");
	const { popup, url } = await openPopup(context, ada, {
		connect: SAVING,
		bookmarks: "public",
	});
	await audience(popup).selectOption({ label: "Only me" });
	await saveButton(popup).click();
	await expect(saved(popup)).toBeVisible();
	expect(await writtenUpToControl(ada)).toEqual([]);
	expect(await storedAudiences(ada)).toMatchObject({ [url]: "private" });
});

test("a page saved to read later never goes, even once it is read and tagged", async ({
	context,
	newUser,
}) => {
	const ada = await newUser("Ada");
	const { popup } = await openPopup(context, ada, {
		connect: SAVING,
		bookmarks: "public",
	});
	const readLater = popup.getByRole("button", { name: "Read later" });
	await readLater.click();
	await expect(readLater).toHaveAttribute("aria-pressed", "true");
	await expect(saved(popup)).toBeVisible();
	await readLater.click();
	await expect(readLater).toHaveAttribute("aria-pressed", "false");
	const tag = popup.getByRole("textbox", { name: "Add a tag" });
	await tag.fill("essays");
	await tag.press("Enter");
	await expect(
		popup.getByRole("button", { name: "Remove tag essays" })
	).toBeVisible();
	expect(await writtenUpToControl(ada)).toEqual([]);
});

test("Favorite saves with the audience shown", async ({ context, newUser }) => {
	const ada = await newUser("Ada");
	const { popup } = await openPopup(context, ada, {
		connect: SAVING,
		bookmarks: "public",
	});
	await audience(popup).selectOption({ label: "Anyone" });
	await popup.getByRole("button", { name: "Favorite" }).click();
	await expect(saved(popup)).toBeVisible();
	const second = await showPopup(context);
	await expect(audience(second.popup)).toBeVisible();
	await second.popup.getByRole("button", { name: "Favorite" }).click();
	await expect(saved(second.popup)).toBeVisible();
	expect(await writtenUpToControl(ada)).toEqual([second.url]);
});

test("the first save says so once, and turning off stops this and later ones", async ({
	context,
	newUser,
}) => {
	const [ada, ben] = await Promise.all([newUser("Ada"), newUser("Ben")]);
	const connect = { ...SAVING, timings: { graceMs: 6000 } };
	const { popup } = await openPopup(context, ada, {
		connect,
		bookmarks: "public",
	});
	await expect(audience(popup)).toBeVisible();
	await saveButton(popup).click();
	const notice =
		"Saved. It's going to your Curius too, where anyone can see it.";
	await expect(popup.getByText(notice)).toBeVisible();
	await popup.getByRole("button", { name: "Turn off" }).click();
	await expect(popup.getByText(notice)).toHaveCount(0);

	const second = await showPopup(context);
	await saveButton(second.popup).click();
	await expect(saved(second.popup)).toBeVisible();
	await expect(second.popup.getByText(/curius/i)).toHaveCount(0);

	// Someone else's later save, held just as long, has gone by now.
	await connectCurius(ben, connect);
	await writtenUpToControl(ben);
	expect(await writtenUrls(ada)).toEqual([]);
});

test("a waiting save can be kept in Gloss, and a sent one says it stays", async ({
	context,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await ada.client.mutation(api.curius.markFirstSendShown, {});
	const { popup, url } = await openPopup(context, ada, {
		connect: { ...SAVING, timings: { graceMs: 5000 } },
		bookmarks: "public",
	});
	await expect(audience(popup)).toBeVisible();
	await saveButton(popup).click();
	await expect(popup.getByText("Waiting to go to Curius")).toBeVisible();
	await popup.getByRole("button", { name: "Keep it in Gloss" }).click();
	await expect(popup.getByText("Waiting to go to Curius")).toHaveCount(0);

	const second = await showPopup(context);
	await expect(audience(second.popup)).toBeVisible();
	await saveButton(second.popup).click();
	await expect.poll(() => writtenUrls(ada)).toEqual([second.url]);
	expect(await writtenUrls(ada)).not.toContain(url);
	await second.popup.reload();
	await expect(second.popup.getByText("Also on Curius")).toBeVisible();
	await saved(second.popup).click();
	await expect(
		second.popup.getByText("Deleted from Gloss. It's still on Curius.")
	).toBeVisible();
	expect(await writtenUrls(ada)).toEqual([second.url]);
});

test("when the settings can't be checked, the page stays in Gloss", async ({
	context,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await connectCurius(ada, SAVING);
	await signIn(context, ada);
	await context.route(`${CONVEX_URL}/api/query*`, (route) =>
		route.request().postData()?.includes("users:getSettings")
			? route.abort()
			: route.fallback()
	);
	const { popup } = await showPopup(context);
	await expect(
		popup.getByText(
			"Couldn't check your settings. This page won't go to Curius."
		)
	).toBeVisible();
	await expect(audience(popup)).toHaveCount(0);
	await saveButton(popup).click();
	await expect(saved(popup)).toBeVisible();
	expect(await writtenUpToControl(ada)).toEqual([]);
});

const NOT_SENDING: Record<string, Setup | undefined> = {
	"not connected": undefined,
	"answered no": { ...SAVING, sendNewSaves: false },
	"not asked yet": { ...SAVING, sendNewSaves: undefined },
	"saving closed": { savingToCurius: false },
};
for (const [name, connect] of Object.entries(NOT_SENDING)) {
	test(`${name}: saving a page doesn't mention Curius`, async ({
		context,
		newUser,
	}) => {
		const ada = await newUser("Ada");
		const { popup } = await openPopup(context, ada, {
			connect,
			bookmarks: "public",
		});
		await expect(audience(popup).locator("option")).toHaveText(PLAIN);
		await expect(chosen(popup)).toHaveText("Anyone");
		await saveButton(popup).click();
		await expect(saved(popup)).toBeVisible();
		await expect(popup.getByText(/curius/i)).toHaveCount(0);
		const bookmark = await ada.client.query(api.bookmarks.list, {
			paginationOpts: { numItems: 10, cursor: null },
		});
		expect(bookmark.page).toHaveLength(1);
		if (connect) expect((await curius(ada)).writes).toEqual([]);
	});
}
