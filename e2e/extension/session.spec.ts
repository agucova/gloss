/**
 * One session across the web app, popup and content scripts.
 *
 * People who sign in with a passkey or magic link have their session in the web
 * app's localStorage and may have no usable cookie on the Convex origin, so
 * these tests sign in there only.
 */

import { WEB_URL } from "../fixtures/backend";
import { addHighlight } from "../fixtures/data";
import {
	articleUrl,
	expect,
	signIn,
	signInOnWeb,
	test,
} from "../fixtures/extension";
import { expectHighlights, openArticle } from "../fixtures/highlights";

test("signing in on the web signs the popup in without a reload", async ({
	context,
	page,
	extensionId,
	newUser,
}) => {
	const popup = await context.newPage();
	await popup.goto(`chrome-extension://${extensionId}/popup.html`);
	await expect(popup.getByRole("button", { name: "Sign in" })).toBeVisible();

	await signInOnWeb(context, await newUser("Ada"));
	await page.goto(WEB_URL);
	await expect(
		page.getByRole("button", { name: /account menu/i })
	).toBeVisible();
	await expect(popup.getByRole("button", { name: "Sign in" })).toHaveCount(0);
});

test("the session outlives the service worker", async ({
	context,
	page,
	extensionId,
	newUser,
}) => {
	await signInOnWeb(context, await newUser("Ada"));
	await page.goto(WEB_URL);
	const popup = await context.newPage();
	await popup.goto(`chrome-extension://${extensionId}/popup.html`);
	await popup.getByRole("button", { name: "Settings" }).click();
	await expect(popup.getByRole("button", { name: "Sign out" })).toBeVisible();

	const workers = await context.newPage();
	await workers.goto("chrome://serviceworker-internals");
	await workers.getByRole("button", { name: "Stop" }).first().click();
	await expect(workers.getByText("STOPPED").first()).toBeVisible();

	await popup.reload();
	await popup.getByRole("button", { name: "Settings" }).click();
	await expect(popup.getByRole("button", { name: "Sign out" })).toBeVisible();
});

test("signing out in the popup signs out open pages too", async ({
	context,
	page: article,
	extensionId,
	newUser,
}) => {
	const ada = await newUser("Ada");
	const url = articleUrl();
	await addHighlight(ada, url, "Knowledge workers often", "private");
	await signIn(context, ada);
	const web = await context.newPage();
	await web.goto(`${WEB_URL}/library`);
	await expect(web.getByText("Knowledge workers often")).toBeVisible();
	await openArticle(article, url);
	await expectHighlights(article, ["Knowledge workers often"]);

	const popup = await context.newPage();
	await popup.goto(`chrome-extension://${extensionId}/popup.html`);
	await popup.getByRole("button", { name: "Settings" }).click();
	await popup.getByRole("button", { name: "Sign out" }).click();
	await expect(popup.getByRole("button", { name: "Sign in" })).toBeVisible();

	await expectHighlights(article, []);
	await expect(web.getByText("Knowledge workers often")).toHaveCount(0);
	await web.goto(`${WEB_URL}/library`);
	await expect(web).toHaveURL(/\/login/);
});

test("signing out on the web signs the extension out", async ({
	context,
	page: article,
	newUser,
}) => {
	const ada = await newUser("Ada");
	const url = articleUrl();
	await addHighlight(ada, url, "Knowledge workers often", "private");
	await signIn(context, ada);
	await openArticle(article, url);
	await expectHighlights(article, ["Knowledge workers often"]);

	const web = await context.newPage();
	await web.goto(WEB_URL);
	await web.getByRole("button", { name: /account menu/i }).click();
	await web.getByRole("menuitem", { name: "Sign out" }).click();
	await expectHighlights(article, []);
});
