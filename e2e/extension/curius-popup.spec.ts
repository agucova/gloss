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
/** Time enough to change something before it is sent. */
const HELD: Setup = { ...SAVING, timings: { graceMs: 6000 } };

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
/** Anything it says about Curius, apart from the choices. */
const aboutCurius = (popup: Page) =>
	popup.locator("output, p").filter({ hasText: /curius/i });
const saveButton = (popup: Page) =>
	popup.getByRole("button", { name: "Save page" });
/** Opening the popup saves the page by itself. */
const saved = (popup: Page) => popup.getByText("Saved.", { exact: true });
const undo = (popup: Page) => popup.getByRole("button", { name: "Undo" });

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
			connect: HELD,
			bookmarks,
		});
		await expect(saved(popup)).toBeVisible();
		await expect(audience(popup).locator("option")).toHaveText(WITH_CURIUS);
		await expect(chosen(popup)).toHaveText(withCurius);
		await expect.poll(() => writtenUrls(ada)).toEqual([url]);

		const second = await showPopup(context);
		await expect(saved(second.popup)).toBeVisible();
		await audience(second.popup).selectOption({ label: withoutCurius });
		await expect(chosen(second.popup)).toHaveText(withoutCurius);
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
	await expect(saved(popup)).toBeVisible();
	expect(await writtenUpToControl(ada)).toEqual([]);
	expect(await storedAudiences(ada)).toMatchObject({ [url]: "private" });
});

test("a page made Only me in time never goes, though the setting is public", async ({
	context,
	newUser,
}) => {
	const ada = await newUser("Ada");
	const { popup, url } = await openPopup(context, ada, {
		connect: HELD,
		bookmarks: "public",
	});
	await expect(saved(popup)).toBeVisible();
	await audience(popup).selectOption({ label: "Only me" });
	await expect
		.poll(() => storedAudiences(ada))
		.toMatchObject({ [url]: "private" });
	await expect(aboutCurius(popup)).toHaveCount(0);
	expect(await writtenUpToControl(ada)).toEqual([]);
	expect(await storedAudiences(ada)).toMatchObject({ [url]: "private" });
});

test("a page put by to read later never goes, even once it is read and tagged", async ({
	context,
	newUser,
}) => {
	const ada = await newUser("Ada");
	const { popup } = await openPopup(context, ada, {
		connect: HELD,
		bookmarks: "public",
	});
	await expect(saved(popup)).toBeVisible();
	const readLater = popup.getByRole("button", { name: "Read later" });
	await readLater.click();
	await expect(readLater).toHaveAttribute("aria-pressed", "true");
	await expect(audience(popup).locator("option")).toHaveText(PLAIN);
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

test("a page saved again after Undo uses the audience shown", async ({
	context,
	newUser,
}) => {
	const ada = await newUser("Ada");
	const { popup } = await openPopup(context, ada, {
		connect: HELD,
		bookmarks: "public",
	});
	await undo(popup).click();
	await expect(saveButton(popup)).toBeEnabled();
	await expect(chosen(popup)).toHaveText("Anyone, and on Curius");
	await audience(popup).selectOption({ label: "Anyone" });
	await popup.getByRole("button", { name: "Favorite" }).click();
	await expect(saved(popup)).toBeVisible();
	const second = await showPopup(context);
	await expect(saved(second.popup)).toBeVisible();
	await expect.poll(() => writtenUrls(ada)).toEqual([second.url]);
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
	const notice =
		"Only you can see this for the first 30 seconds. Then it goes to your Curius too, where anyone can see it.";
	await expect(popup.getByText(notice)).toBeVisible();
	await popup.getByRole("button", { name: "Turn off" }).click();
	await expect(popup.getByText(notice)).toHaveCount(0);

	const second = await showPopup(context);
	await expect(saved(second.popup)).toBeVisible();
	await expect(second.popup.getByText(/curius/i)).toHaveCount(0);

	// Someone else's later save, held just as long, has gone by now.
	await connectCurius(ben, connect);
	await writtenUpToControl(ben);
	expect(await writtenUrls(ada)).toEqual([]);
});

test("a waiting save can be undone or kept in Gloss, and a sent one stays", async ({
	context,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await ada.client.mutation(api.curius.markFirstSendShown, {});
	const { popup } = await openPopup(context, ada, {
		connect: { ...SAVING, timings: { graceMs: 10_000 } },
		bookmarks: "public",
	});
	const held =
		"Only you can see this for the first 30 seconds. Change it or undo before then.";
	await expect(popup.getByText(held)).toBeVisible();
	await undo(popup).click();
	// Saved on purpose, it isn't held in Gloss.
	await saveButton(popup).click();
	await expect(popup.getByText(/^Not on Curius yet/)).toBeVisible();
	await undo(popup).click();
	await expect(saveButton(popup)).toBeEnabled();

	const kept = await showPopup(context);
	await expect(kept.popup.getByText(held)).toBeVisible();
	await kept.popup.reload();
	await expect(kept.popup.getByText(held)).toBeVisible();
	await expect(chosen(kept.popup)).toHaveText("Anyone, and on Curius");
	await audience(kept.popup).selectOption({ label: "Only me" });
	await expect(aboutCurius(kept.popup)).toHaveCount(0);
	await expect(kept.popup.getByText(held)).toHaveCount(0);

	const sent = await showPopup(context);
	await expect(saved(sent.popup)).toBeVisible();
	await expect
		.poll(() => writtenUrls(ada), { timeout: 25_000 })
		.toEqual([sent.url]);
	await sent.popup.reload();
	await expect(sent.popup.getByText("Also on Curius")).toBeVisible();
	await sent.popup.getByRole("button", { name: "Delete" }).click();
	await expect(sent.popup.getByText("Deleted from Gloss.")).toBeVisible();
	await expect(sent.popup.getByText("It's still on Curius.")).toBeVisible();
	expect(await writtenUrls(ada)).toEqual([sent.url]);
});

test("when the settings can't be checked, nothing is saved until asked", async ({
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
	expect(await storedAudiences(ada)).toEqual({});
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
		await expect(saved(popup)).toBeVisible();
		await expect(audience(popup).locator("option")).toHaveText(PLAIN);
		await expect(chosen(popup)).toHaveText("Anyone");
		await expect(popup.getByText(/curius/i)).toHaveCount(0);
		const bookmark = await ada.client.query(api.bookmarks.list, {
			paginationOpts: { numItems: 10, cursor: null },
		});
		expect(bookmark.page).toHaveLength(1);
		if (connect) expect((await curius(ada)).writes).toEqual([]);
	});
}

test("a page Gloss sent can be taken off Curius after deleting it", async ({
	context,
	newUser,
}) => {
	const ada = await newUser("Ada");
	const { popup, url } = await openPopup(context, ada, {
		connect: SAVING,
		bookmarks: "public",
	});
	await expect.poll(() => writtenUrls(ada)).toEqual([url]);

	// The popup learns that the page was sent when it opens.
	await popup.reload();
	await expect(popup.getByText("Also on Curius")).toBeVisible();
	await popup.getByRole("button", { name: "Delete" }).click();
	await expect(popup.getByText(/It's still on Curius\./)).toBeVisible();
	await popup.getByRole("button", { name: "Remove it there" }).click();
	await expect(popup.getByText("Removing it from Curius.")).toBeVisible();
	await expect
		.poll(async () => JSON.stringify((await curius(ada)).library).includes(url))
		.toBe(false);
});
