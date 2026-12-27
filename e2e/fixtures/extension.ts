import {
	type BrowserContext,
	chromium,
	expect,
	test as base,
} from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
	authStorageValue,
	createUser,
	deleteUser,
	type TestUser,
	WEB_URL,
} from "./backend";
import { CuriusSite } from "./curius";

export { expect };

const fixturesDir = path.dirname(fileURLToPath(import.meta.url));

// The development-mode build, which targets the dev backend from `.env`. The
// release build in `chrome-mv3` talks to production and must never run here.
const EXTENSION_PATH = path.resolve(
	fixturesDir,
	"../../apps/extension",
	process.env.GLOSS_EXT_OUT_DIR ?? ".output",
	"chrome-mv3-dev"
);

const ARTICLE_HTML = readFileSync(
	path.join(fixturesDir, "test-page.html"),
	"utf-8"
);

const ARTICLE_ORIGIN = "https://article.e2e.example.com";

/** A page address no other test uses, served from `test-page.html`. */
export function articleUrl(): string {
	return `${ARTICLE_ORIGIN}/${randomUUID()}`;
}

/** No test may contact the real site. */
const CURIUS_UNREACHABLE = [
	"--host-resolver-rules=MAP curius.app ~NOTFOUND, MAP *.curius.app ~NOTFOUND",
];

/** Launch Chromium with the extension installed and test articles served. */
export async function launchBrowser(
	user?: TestUser,
	curiusArgs: string[] = CURIUS_UNREACHABLE,
	/** Reuse a directory to reopen the same browser. */
	profileDir = ""
): Promise<BrowserContext> {
	const context = await chromium.launchPersistentContext(profileDir, {
		headless: false,
		channel: "chromium",
		args: [
			"--headless=new",
			`--disable-extensions-except=${EXTENSION_PATH}`,
			`--load-extension=${EXTENSION_PATH}`,
			"--disable-default-apps",
			"--no-first-run",
			...curiusArgs,
		],
	});
	await context.route(`${ARTICLE_ORIGIN}/**`, (route) =>
		route.fulfill({ contentType: "text/html", body: ARTICLE_HTML })
	);
	if (user) await signIn(context, user);
	return context;
}

/** Sign in both the extension, by cookie, and the web app. */
export async function signIn(
	context: BrowserContext,
	user: TestUser
): Promise<void> {
	await context.addCookies(
		user.cookies.map((cookie) => ({
			...cookie,
			expires: cookie.expires ?? Math.floor(Date.now() / 1000) + 86_400,
		}))
	);
	await signInOnWeb(context, user);
}

/** Give the web app a session and leave the extension to find it. */
export async function signInOnWeb(
	context: BrowserContext,
	user: TestUser
): Promise<void> {
	// Set on a blank page of the web origin instead of through an init script,
	// which would sign the user back in on every navigation.
	const seedUrl = `${WEB_URL}/__e2e-sign-in`;
	await context.route(seedUrl, (route) =>
		route.fulfill({ contentType: "text/html", body: "" })
	);
	const page = await context.newPage();
	// A second navigation can interrupt the first try. Repeating it is harmless.
	await expect(async () => {
		await page.goto(seedUrl);
		await page.evaluate(
			(value) => localStorage.setItem("better-auth_cookie", value),
			authStorageValue(user)
		);
	}).toPass({ timeout: 10_000 });
	await page.close();
}

export async function getExtensionId(context: BrowserContext): Promise<string> {
	const worker =
		context.serviceWorkers()[0] ??
		(await context.waitForEvent("serviceworker"));
	const id = worker.url().split("/")[2];
	if (!id) throw new Error(`Unexpected service worker URL ${worker.url()}`);
	return id;
}

/**
 * Stop the extension's background worker, as Chrome does when it is idle.
 *
 * Chrome starts it again at once if something is waiting for it, often within a
 * millisecond, so its status page may never show "STOPPED". The events that
 * page is drawn from do include every stop.
 */
export async function stopWorker(context: BrowserContext): Promise<void> {
	const id = await getExtensionId(context);
	const page = await context.newPage();
	const session = await context.newCDPSession(page);
	const stopped = new Promise<void>((resolve) => {
		session.on("ServiceWorker.workerVersionUpdated", ({ versions }) => {
			const isStopped = versions.some(
				({ scriptURL, runningStatus }) =>
					scriptURL.startsWith(`chrome-extension://${id}/`) &&
					runningStatus === "stopped"
			);
			if (isStopped) resolve();
		});
	});
	await page.goto("chrome://serviceworker-internals");
	const stop = page.getByRole("button", { name: "Stop" }).first();
	await expect(stop).toBeVisible();
	await session.send("ServiceWorker.enable");
	await stop.click();
	await stopped;
	await page.close();
}

export const test = base.extend<{
	/**
	 * What curius.app resolves to in the browser. A test fails if anything calls
	 * its API, which only Gloss's server may do.
	 */
	curiusSite: CuriusSite;
	context: BrowserContext;
	extensionId: string;
	/** Create a user that is deleted when the test ends. */
	newUser: (name: string) => Promise<TestUser>;
	/** A second browser with the extension, for tests between two people. */
	openBrowser: (user?: TestUser) => Promise<BrowserContext>;
}>({
	curiusSite: async ({}, use) => {
		const site = await CuriusSite.start();
		await use(site);
		await site.stop();
		expect(site.apiCalls).toEqual([]);
	},

	context: async ({ curiusSite }, use) => {
		const context = await launchBrowser(undefined, curiusSite.browserArgs);
		await use(context);
		await context.close();
	},

	extensionId: async ({ context }, use) => {
		await use(await getExtensionId(context));
	},

	newUser: async ({}, use) => {
		const users: TestUser[] = [];
		await use(async (name) => {
			const user = await createUser(name);
			users.push(user);
			return user;
		});
		await Promise.all(users.map(deleteUser));
	},

	openBrowser: async ({ curiusSite }, use) => {
		const contexts: BrowserContext[] = [];
		await use(async (user) => {
			const context = await launchBrowser(user, curiusSite.browserArgs);
			contexts.push(context);
			return context;
		});
		await Promise.all(contexts.map((context) => context.close()));
	},
});
