import type { BrowserContext } from "@playwright/test";

import { WEB_URL } from "../fixtures/backend";
import { curius, curiusAccount, importFinished } from "../fixtures/curius";
import {
	articleUrl,
	expect,
	getExtensionId,
	signIn,
	test,
} from "../fixtures/extension";

/** As the browser does right after adding the extension. */
async function announceInstall(context: BrowserContext): Promise<void> {
	const [worker] = context.serviceWorkers();
	if (!worker) throw new Error("The extension isn't running");
	await worker.evaluate(() => {
		const { onInstalled } = (
			globalThis as unknown as {
				chrome: {
					runtime: {
						onInstalled: { dispatch: (details: { reason: string }) => void };
					};
				};
			}
		).chrome.runtime;
		onInstalled.dispatch({ reason: "install" });
	});
}

/** Pages can't say, since Playwright makes each one believe it is in front. */
async function activeTab(context: BrowserContext): Promise<string | undefined> {
	return await context.serviceWorkers()[0]?.evaluate(async () => {
		const { tabs } = (
			globalThis as unknown as {
				chrome: {
					tabs: { query: (of: object) => Promise<{ url?: string }[]> };
				};
			}
		).chrome;
		return (await tabs.query({ active: true }))[0]?.url;
	});
}

for (const path of ["/install", "/welcome"]) {
	test(`installing from ${path} brings the setup steps back to the front`, async ({
		context,
		page,
		newUser,
	}) => {
		const ada = await newUser("Ada");
		await signIn(context, ada);
		await getExtensionId(context);
		await page.goto(WEB_URL + path);
		await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
		await page.evaluate(() => {
			(window as unknown as { before: boolean }).before = true;
		});
		// The store, in a tab of its own.
		const store = await context.newPage();
		await store.goto(articleUrl());
		await store.bringToFront();
		await expect.poll(() => activeTab(context)).toBe(store.url());

		await announceInstall(context);
		await expect(page).toHaveURL(`${WEB_URL}/welcome`);
		await expect(
			page.getByRole("heading", { name: "Extension added (done)" })
		).toBeVisible();
		// Loaded again, which is what lets the extension into the page.
		expect(await page.evaluate(() => "before" in window)).toBe(false);
		await expect.poll(() => activeTab(context)).toBe(`${WEB_URL}/welcome`);
	});
}

test("with several setup tabs, the one used last comes back", async ({
	context,
	page,
	newUser,
}) => {
	await signIn(context, await newUser("Ada"));
	await getExtensionId(context);
	await page.goto(`${WEB_URL}/install`);
	const last = await context.newPage();
	await last.goto(`${WEB_URL}/install?last`);
	await last.bringToFront();
	const store = await context.newPage();
	await store.goto(articleUrl());

	await announceInstall(context);
	await expect(last).toHaveURL(`${WEB_URL}/welcome`);
	await expect.poll(() => activeTab(context)).toBe(`${WEB_URL}/welcome`);
	await expect(page).toHaveURL(`${WEB_URL}/install`);
});

test("with the extension, connecting Curius returns to the steps", async ({
	context,
	page,
	curiusSite: _site,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await curius(ada, {
		account: curiusAccount(ada),
		library: [{ url: "https://example.com/old", highlights: ["An old line"] }],
	});
	await signIn(context, ada);
	const curiusTab = await context.newPage();
	await curiusTab.goto("https://curius.app/");
	await curiusTab.getByRole("button", { name: "Sign in to Curius" }).click();
	await curiusTab.waitForURL("**/sign-in");
	await curiusTab.close();

	await page.goto(`${WEB_URL}/welcome`);
	await expect(
		page.getByRole("heading", { name: "Extension added (done)" })
	).toBeVisible();
	await page.getByRole("link", { name: "Connect Curius" }).click();
	await page.getByRole("button", { name: "Connect Curius" }).click();
	await page.getByRole("button", { name: "Connect and import" }).click();
	await expect(page).toHaveURL(`${WEB_URL}/welcome`);
	await expect(
		page.getByRole("heading", { name: "Curius connected (done)" })
	).toBeVisible();
	await expect(
		page.getByRole("link", { name: "Try it on an article about margins" })
	).toBeVisible();
	await importFinished(ada);
});
