/** Where someone lets Gloss run in private windows, it does nothing unasked. */

import type { BrowserContext, Page, Worker } from "@playwright/test";

import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { api } from "../../convex/_generated/api";
import { authStorageValue, type TestUser, WEB_URL } from "../fixtures/backend";
import { addHighlight, befriend } from "../fixtures/data";
import {
	articleUrl,
	expect,
	getExtensionId,
	launchBrowser,
	signIn,
	test as base,
} from "../fixtures/extension";
import {
	expectHighlights,
	openArticle,
	selectText,
	waitForGloss,
} from "../fixtures/highlights";
import { readSent, record } from "../fixtures/traffic";

const PASSAGE = "Knowledge workers often";

/** The parts of Chrome's API used here. */
declare const chrome: {
	action: { openPopup: (options: { windowId: number }) => Promise<void> };
	developerPrivate: {
		updateExtensionConfiguration: (change: {
			extensionId: string;
			incognitoAccess: boolean;
		}) => Promise<void>;
	};
	extension: { isAllowedIncognitoAccess: () => Promise<boolean> };
	windows: {
		create: (options: { incognito: boolean; url: string }) => Promise<unknown>;
		getAll: () => Promise<Array<{ id?: number; incognito: boolean }>>;
		update: (id: number, change: { focused: boolean }) => Promise<unknown>;
	};
};

const test = base.extend<{
	/** A browser where the extension is allowed in private windows. */
	allowed: (user: TestUser) => Promise<BrowserContext>;
}>({
	allowed: async ({}, use) => {
		const profile = await mkdtemp(path.join(tmpdir(), "gloss-private-"));
		let context = await launchBrowser(undefined, undefined, profile);
		const extensionId = await getExtensionId(context);
		const settings = await context.newPage();
		await settings.goto("chrome://extensions");
		await settings.evaluate(
			(id) =>
				chrome.developerPrivate.updateExtensionConfiguration({
					extensionId: id,
					incognitoAccess: true,
				}),
			extensionId
		);
		await context.close();
		// Chrome stops the extension to change this. It is back after a restart.
		context = await launchBrowser(undefined, undefined, profile);
		await use(async (user) => {
			await signIn(context, user);
			return context;
		});
		await context.close();
		await rm(profile, { recursive: true, force: true });
	},
});

async function getWorker(context: BrowserContext): Promise<Worker> {
	await getExtensionId(context);
	const [worker] = context.serviceWorkers();
	if (!worker) throw new Error("The extension isn't running");
	return worker;
}

/** A page in a new private window. */
async function openPrivately(
	context: BrowserContext,
	worker: Worker,
	url: string
): Promise<Page> {
	const opened = context.waitForEvent("page");
	await worker.evaluate(async (address) => {
		if (!(await chrome.extension.isAllowedIncognitoAccess())) {
			throw new Error("Not allowed in private windows");
		}
		await chrome.windows.create({ incognito: true, url: address });
	}, url);
	return await opened;
}

/** Press the toolbar button, in the private window or the ordinary one. */
async function pressToolbarButton(worker: Worker, incognito: boolean) {
	await worker.evaluate(async (isPrivate) => {
		const windows = await chrome.windows.getAll();
		const id = windows.find((window) => window.incognito === isPrivate)?.id;
		if (id === undefined) throw new Error("No such window");
		await chrome.windows.update(id, { focused: true });
		await chrome.action.openPopup({ windowId: id });
	}, incognito);
}

test("nothing about a page is sent or saved by itself", async ({
	allowed,
	newUser,
}) => {
	test.setTimeout(90_000);
	const [ada, ben] = await Promise.all([newUser("Ada"), newUser("Ben")]);
	await befriend(ada, ben);
	const [url, ordinaryUrl] = [articleUrl(), articleUrl()];
	await addHighlight(ben, url, PASSAGE, "friends");
	const context = await allowed(ada);
	const worker = await getWorker(context);
	await record(worker);
	const isSaved = async (address: string) =>
		(await ada.client.query(api.bookmarks.checkUrl, { url: address })) !== null;

	const page = await openPrivately(context, worker, url);
	await waitForGloss(page);
	await pressToolbarButton(worker, true);
	// The popup asks for this when it is open and ready.
	await expect
		.poll(() => readSent(worker))
		.toContain("curius:getConnectionStatus");
	await page.waitForTimeout(3000);

	const sent = await readSent(worker);
	const hash = createHash("sha256").update(url).digest("hex");
	expect(sent).not.toContain("urlHashPrefix");
	expect(sent).not.toContain(hash.slice(0, 8));
	expect(sent).not.toContain(new URL(url).pathname);
	expect(sent).not.toContain("refreshFriends");
	await expectHighlights(page, []);
	expect(await isSaved(url)).toBe(false);

	// The same steps in an ordinary window do all of that.
	await page.close();
	const ordinary = await context.newPage();
	await openArticle(ordinary, ordinaryUrl);
	await pressToolbarButton(worker, false);
	await expect.poll(() => isSaved(ordinaryUrl)).toBe(true);
	expect(await readSent(worker)).toContain("urlHashPrefix");
	expect(await readSent(worker)).toContain("refreshFriends");
});

test("a highlight made on purpose is saved for its owner alone", async ({
	allowed,
	newUser,
}) => {
	test.setTimeout(90_000);
	const ada = await newUser("Ada");
	// Their usual choice, which must not carry over.
	await ada.client.mutation(api.users.updateSettings, {
		highlightsVisibility: "public",
	});
	const url = articleUrl();
	const context = await allowed(ada);
	const page = await openPrivately(context, await getWorker(context), url);
	await waitForGloss(page);
	await selectText(page, PASSAGE);
	const toolbar = page.getByRole("toolbar", { name: "Gloss" });
	await expect(toolbar.locator("option:checked")).toHaveText("Only me");
	await toolbar.getByRole("button", { name: "Highlight" }).click();
	await expectHighlights(page, [PASSAGE]);
	const saved = async () => {
		const { page: items } = await ada.client.query(api.highlights.listMine, {
			paginationOpts: { numItems: 5, cursor: null },
		});
		return items.map((item) => [item.url, item.visibility]);
	};
	await expect.poll(saved).toEqual([[url, "private"]]);
});

test("signing in, signing out and connecting Curius there change nothing", async ({
	allowed,
	newUser,
}) => {
	test.setTimeout(90_000);
	const [ada, ben] = await Promise.all([newUser("Ada"), newUser("Ben")]);
	const context = await allowed(ada);
	const worker = await getWorker(context);
	const popup = await context.newPage();
	await popup.goto(
		`chrome-extension://${await getExtensionId(context)}/popup.html`
	);
	await popup.getByRole("button", { name: "Settings" }).click();
	const account = popup.getByText(`Signed in as ${ada.name}`);
	await expect(account).toBeVisible();

	const blank = `${WEB_URL}/__e2e-private`;
	await context.route(blank, (route) =>
		route.fulfill({ contentType: "text/html", body: "" })
	);
	const page = await openPrivately(context, worker, blank);
	await page.evaluate(
		(value) => localStorage.setItem("better-auth_cookie", value),
		authStorageValue(ben)
	);
	await page.goto(`${WEB_URL}/connect/curius`);
	await page.getByRole("button", { name: "Connect Curius" }).click();
	await expect(
		page.getByRole("heading", { name: "This needs an ordinary window" })
	).toBeVisible();

	// The page looks for a changed session every second.
	await page.waitForTimeout(2500);
	await popup.reload();
	await popup.getByRole("button", { name: "Settings" }).click();
	await expect(account).toBeVisible();
	await page.evaluate(() => localStorage.removeItem("better-auth_cookie"));
	await page.waitForTimeout(2500);
	await popup.reload();
	await popup.getByRole("button", { name: "Settings" }).click();
	await expect(account).toBeVisible();
});
