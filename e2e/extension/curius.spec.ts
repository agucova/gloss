/**
 * Curius through the interface: connecting, what happens to the login, saving
 * from a page, and disconnecting. See docs/curius-experience.md. The rules for
 * what is sent are covered in web/curius-saving.spec.ts.
 *
 * The `curiusSite` fixture also fails any test here whose browser calls
 * Curius' API: only Gloss's server may.
 */

import type { BrowserContext, Page } from "@playwright/test";

import { readFile } from "node:fs/promises";

import { api } from "../../convex/_generated/api";
import { CONVEX_URL, type TestUser, WEB_URL } from "../fixtures/backend";
import {
	connectCurius,
	curius,
	curiusAccount,
	type CuriusBookmark,
	importFinished,
} from "../fixtures/curius";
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
	openHighlight,
} from "../fixtures/highlights";

const PASSAGE = "Knowledge workers often";
const LIBRARY: CuriusBookmark[] = [
	{
		url: "https://example.com/first",
		title: "First page",
		highlights: ["A line from the first page", "Another line from it"],
	},
	{ url: "https://example.com/second", title: "Second page" },
	{ url: "https://example.com/later", title: "To read page", toRead: true },
];
const IMPORTED = {
	pages: LIBRARY.map(({ url }) => url).toSorted(),
	highlights: LIBRARY.flatMap(({ highlights = [] }) => highlights).toSorted(),
	readLater: ["https://example.com/later"],
};

async function savedLibrary(user: TestUser) {
	const paginationOpts = { numItems: 100, cursor: null };
	const [bookmarks, highlights, readLater] = await Promise.all([
		user.client.query(api.bookmarks.list, { paginationOpts }),
		user.client.query(api.highlights.listMine, { paginationOpts }),
		user.client.query(api.bookmarks.listReadLater, {}),
	]);
	return {
		pages: bookmarks.page.map(({ url }) => url).toSorted(),
		highlights: highlights.page.map(({ text }) => text).toSorted(),
		readLater: readLater.items.map(({ url }) => url),
	};
}

const status = (user: TestUser) =>
	user.client.query(api.curius.getConnectionStatus, {});

const friendsLoaded = (user: TestUser) =>
	expect
		.poll(
			async () =>
				(await user.client.query(api.curius.friendFeed, {})).items.length
		)
		.toBe(1);

async function logInToCurius(context: BrowserContext): Promise<void> {
	const page = await context.newPage();
	await page.goto("https://curius.app/");
	await page.getByRole("button", { name: "Sign in to Curius" }).click();
	await page.waitForURL("**/sign-in");
	await page.close();
}

/** Go through the connect page up to "Is this you?". */
async function findAccount(page: Page): Promise<void> {
	await page.goto(`${WEB_URL}/connect/curius`);
	await page.getByRole("button", { name: "Connect Curius" }).click();
	await expect(
		page.getByRole("heading", { name: "Is this you?" })
	).toBeVisible();
}

/** Everything the extension keeps, as text. */
async function extensionStorage(context: BrowserContext): Promise<string> {
	const page = await context.newPage();
	await page.goto(
		`chrome-extension://${await getExtensionId(context)}/popup.html`
	);
	const stored = await page.evaluate(async () => {
		const { storage } = (
			globalThis as unknown as {
				chrome: {
					storage: Record<string, { get: (keys: null) => Promise<object> }>;
				};
			}
		).chrome;
		return JSON.stringify(
			await Promise.all(
				["local", "session", "sync"].map((area) => storage[area]?.get(null))
			)
		);
	});
	await page.close();
	return stored;
}

test("1, 3, 10: the login leaves the browser once, on Connect, and is never seen again", async ({
	context,
	page,
	curiusSite,
	newUser,
}) => {
	const ada = await newUser("Ada");
	const secret = curiusSite.session;
	const handedOver: string[] = [];
	const leaks: string[] = [];
	const checks: Promise<string>[] = [];
	context.on("request", (request) => {
		if (request.postData()?.includes(secret)) handedOver.push(request.url());
	});
	context.on("response", (response) => {
		if (response.url().startsWith("https://curius.app")) return;
		// Redirects and cancelled requests have no body to check.
		const body = response.text().catch(() => "");
		checks.push(body);
		void body.then(
			(text) => text.includes(secret) && leaks.push(response.url())
		);
	});
	page.on("websocket", (socket) => {
		const check = ({ payload }: { payload: string | Buffer }) => {
			if (payload.toString().includes(secret)) leaks.push(socket.url());
		};
		socket.on("framesent", check);
		socket.on("framereceived", check);
	});

	await curius(ada, { account: curiusAccount(ada), library: LIBRARY });
	await signIn(context, ada);
	await logInToCurius(context);
	const visits = curiusSite.requests.length;

	await page.goto(`${WEB_URL}/connect/curius`);
	const connect = page.getByRole("button", { name: "Connect Curius" });
	await expect(connect).toBeVisible();
	await expect(page.getByText("This shares your Curius login")).toBeVisible();
	expect((await curius(ada)).requests).toEqual([]);
	expect(handedOver).toEqual([]);

	await connect.click();
	const { name, handle } = curiusAccount(ada);
	await expect(page.getByText(name)).toBeVisible();
	await expect(page.getByText(`@${handle} on Curius`)).toBeVisible();
	for (const count of [/^3 pages$/, /^1 to read$/]) {
		await expect(
			page.getByRole("listitem").filter({ hasText: count })
		).toBeVisible();
	}
	expect((await savedLibrary(ada)).pages).toEqual([]);

	await page.getByRole("button", { name: "Connect and import" }).click();
	await expect(page).toHaveURL(`${WEB_URL}/`);
	await expect.poll(() => savedLibrary(ada)).toEqual(IMPORTED);
	expect(curiusSite.requests).toHaveLength(visits);

	await page.goto(`${WEB_URL}/settings`);
	await expect(page.getByText(`Connected as ${name}`)).toBeVisible();
	expect(await page.content()).not.toContain(secret);
	const [download] = await Promise.all([
		page.waitForEvent("download"),
		page.getByRole("button", { name: "Export" }).click(),
	]);
	const exported = await readFile(await download.path(), "utf-8");
	expect(exported).toContain("https://example.com/first");
	expect(exported).not.toContain(secret);
	expect(await extensionStorage(context)).not.toContain(secret);
	expect(JSON.stringify(await status(ada))).not.toContain(secret);

	await Promise.all(checks);
	expect(leaks).toEqual([]);
	expect(handedOver).toEqual([expect.stringContaining(CONVEX_URL)]);
});

test("2: logging in on the Curius tab carries on by itself", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await curius(ada, { account: curiusAccount(ada), library: LIBRARY });
	await signIn(context, ada);
	await page.goto(`${WEB_URL}/connect/curius`);
	const [curiusTab] = await Promise.all([
		context.waitForEvent("page"),
		page.getByRole("button", { name: "Connect Curius" }).click(),
	]);
	await expect(
		page.getByRole("heading", { name: "Log in to Curius" })
	).toBeVisible();
	await curiusTab.waitForURL("https://curius.app/login");
	await curiusTab.getByRole("button", { name: "Sign in to Curius" }).click();
	await expect(
		page.getByRole("heading", { name: "Is this you?" })
	).toBeVisible();
});

test("3: cancelling forgets the login and imports nothing", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await curius(ada, { account: curiusAccount(ada), library: LIBRARY });
	await signIn(context, ada);
	await logInToCurius(context);
	await findAccount(page);
	const { requests } = await curius(ada);

	await page.getByRole("button", { name: "Cancel" }).click();
	await expect(
		page.getByRole("button", { name: "Connect Curius" })
	).toBeVisible();
	expect(await ada.client.query(api.curius.getPending, {})).toBeNull();
	await expect(
		ada.client.mutation(api.curius.confirmConnect, { visibility: "friends" })
	).rejects.toThrow();
	expect(await status(ada)).toMatchObject({ connected: false });
	expect((await savedLibrary(ada)).pages).toEqual([]);
	expect((await curius(ada)).requests).toEqual(requests);
});

test("4, 16: an import and a save both finish after the browser closes", async ({
	newUser,
	openBrowser,
}) => {
	const ada = await newUser("Ada");
	test.slow();
	const library = Array.from({ length: 45 }, (_, index) => ({
		url: `https://example.com/${String(index).padStart(2, "0")}`,
		title: `Page ${index}`,
		highlights: [`Line ${index}`],
	}));
	await curius(ada, {
		account: curiusAccount(ada),
		library,
		savingToCurius: true,
		// Long enough to still be waiting when the second browser has closed.
		timings: { graceMs: 20_000 },
	});
	const first = await openBrowser(ada);
	await logInToCurius(first);
	const page = await first.newPage();
	await findAccount(page);
	await expect(
		page.getByRole("switch", { name: "New saves also go to your Curius" })
	).toBeChecked();
	await page.getByRole("button", { name: "Connect and import" }).click();
	await expect(page).toHaveURL(`${WEB_URL}/`);
	await first.close();
	await importFinished(ada);
	expect((await savedLibrary(ada)).pages).toHaveLength(45);

	const second = await openBrowser(ada);
	const article = await second.newPage();
	await openArticle(article, articleUrl());
	await createHighlight(article, PASSAGE);
	await expect
		.poll(async () => (await savedLibrary(ada)).highlights)
		.toContain(PASSAGE);
	await second.close();
	expect((await curius(ada)).writes).toEqual([]);
	await expect
		.poll(async () => (await curius(ada)).writes, { timeout: 40_000 })
		.toHaveLength(1);
	expect((await curius(ada)).library.at(-1)?.highlights).toEqual([PASSAGE]);
});

test("5: importing twice doubles nothing, and removal keeps what was touched", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await connectCurius(ada, { library: LIBRARY });
	expect(await savedLibrary(ada)).toEqual(IMPORTED);
	const bookmark = await ada.client.query(api.bookmarks.checkUrl, {
		url: "https://example.com/second",
	});
	if (!bookmark) throw new Error("The second page was not imported");
	await ada.client.mutation(api.bookmarks.update, {
		id: bookmark._id,
		tags: ["kept"],
	});

	await signIn(context, ada);
	await page.goto(`${WEB_URL}/settings`);
	const before = (await curius(ada)).requests.length;
	await page.getByRole("button", { name: "Import again" }).click();
	await expect
		.poll(async () => (await curius(ada)).requests.length)
		.toBeGreaterThan(before);
	await importFinished(ada);
	expect(await savedLibrary(ada)).toEqual(IMPORTED);

	await page
		.getByRole("button", { name: "Remove everything imported" })
		.click();
	await page
		.getByRole("alertdialog")
		.getByRole("button", { name: "Remove" })
		.click();
	await expect
		.poll(() => savedLibrary(ada))
		.toEqual({
			pages: ["https://example.com/second"],
			highlights: [],
			readLater: [],
		});
	expect((await curius(ada)).library).toEqual(LIBRARY);
});

test("6, 7: with saving closed, reading and saving tell Curius nothing and never offer to", async ({
	context,
	page,
	extensionId,
	newUser,
}) => {
	const ada = await newUser("Ada");
	const url = articleUrl();
	await connectCurius(ada, {
		savingToCurius: false,
		friendHighlights: [
			{
				url,
				text: "A third paragraph",
				author: { id: "priya", name: "Priya", handle: "priya" },
			},
		],
	});
	await friendsLoaded(ada);
	await signIn(context, ada);

	await openArticle(page, url);
	await expectHighlights(page, ["A third paragraph"]);
	await createHighlight(page, PASSAGE);
	const panel = await openHighlight(page, PASSAGE);
	await expect(
		panel
			.getByRole("combobox", { name: "Who can see this highlight" })
			.locator("option")
	).toHaveText(["Only me", "Gloss friends", "Anyone"]);
	const popup = await context.newPage();
	await popup.goto(`chrome-extension://${extensionId}/popup.html`);
	await popup.getByRole("button", { name: "Settings" }).click();
	const settings = await context.newPage();
	await settings.goto(`${WEB_URL}/settings`);
	await expect(settings.getByText("Connected as")).toBeVisible();
	const home = await context.newPage();
	await home.goto(WEB_URL);
	await expect(
		home.getByRole("heading", { name: "From friends" })
	).toBeVisible();
	for (const surface of [page, popup, settings, home]) {
		await expect(
			surface.getByText(
				/and (on )?curius\b(?!')|go(ing)? to your curius|also (go to|on) curius/i
			)
		).toHaveCount(0);
	}

	const state = await curius(ada);
	expect(state.writes).toEqual([]);
	const sent = JSON.stringify(state.requests);
	expect(sent).not.toContain(url);
	expect(sent).not.toContain(PASSAGE);
});

test("the first save says where it goes, and can be stopped there", async ({
	context,
	page,
	newUser,
}) => {
	const saving = {
		savingToCurius: true,
		sendNewSaves: true,
		timings: { graceMs: 6000 },
	};
	const ada = await newUser("Ada");
	await connectCurius(ada, saving);
	await signIn(context, ada);
	await openArticle(page, articleUrl());
	await createHighlight(page, PASSAGE);
	const toast = page.getByRole("status");
	await expect(toast).toContainText("It's going to your Curius too");
	await toast.getByRole("button", { name: "Turn off" }).click();
	await expect
		.poll(() => status(ada))
		.toMatchObject({ sendNewSaves: false, sync: { waiting: 0 } });

	// Someone else's later save, held just as long, has gone by now.
	const ben = await newUser("Ben");
	await connectCurius(ben, saving);
	await ben.client.mutation(api.bookmarks.create, {
		url: "https://example.com/control",
		toCurius: true,
	});
	await expect.poll(async () => (await curius(ben)).writes).toHaveLength(1);
	expect((await curius(ada)).writes).toEqual([]);
});

test("a highlight's details follow it to Curius and back", async ({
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
	const url = articleUrl();
	await openArticle(page, url);
	await createHighlight(page, PASSAGE);
	await expect.poll(async () => (await curius(ada)).writes).toHaveLength(1);

	await openArticle(page, url);
	const panel = await openHighlight(page, PASSAGE);
	await expect(panel.getByText("Also on Curius")).toBeVisible();
	const audience = panel.getByRole("combobox", {
		name: "Who can see this highlight",
	});
	await expect(audience.locator("option:checked")).toHaveText(
		"Friends and Curius"
	);

	// Narrowing the audience says the copy is still there, and removes it only
	// when asked to.
	await audience.selectOption({ label: "Only me" });
	await expect(panel.getByText("This is still on Curius.")).toBeVisible();
	expect((await curius(ada)).library[0]?.highlights).toEqual([PASSAGE]);
	await panel.getByRole("button", { name: "Remove it there" }).click();
	await expect
		.poll(async () => (await curius(ada)).library[0]?.highlights)
		.toEqual([null]);
	expect((await savedLibrary(ada)).highlights).toEqual([PASSAGE]);
});

test("11: disconnecting forgets friends and keeps imports", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	const url = articleUrl();
	await connectCurius(ada, {
		library: LIBRARY,
		friendHighlights: [
			{ url, text: PASSAGE, author: { id: "priya", name: "Priya" } },
		],
	});
	await friendsLoaded(ada);
	await signIn(context, ada);
	const article = await context.newPage();
	await openArticle(article, url);
	const panel = await openHighlight(article, PASSAGE);
	await expect(panel).toContainText("Priya is on Curius");
	await expect(panel.getByRole("textbox")).toHaveCount(0);

	await page.goto(`${WEB_URL}/settings`);
	await page.getByRole("button", { name: "Disconnect" }).click();
	await page
		.getByRole("alertdialog")
		.getByRole("button", { name: "Disconnect" })
		.click();
	await expect(
		page.getByRole("link", { name: "Connect Curius" })
	).toBeVisible();
	const { requests } = await curius(ada);

	expect((await ada.client.query(api.curius.friendFeed, {})).items).toEqual([]);
	await openArticle(article, url);
	await expectHighlights(article, []);
	expect(await savedLibrary(ada)).toEqual(IMPORTED);
	await ada.client.mutation(api.curius.refreshFriends, {});
	expect((await curius(ada)).requests).toEqual(requests);
});
