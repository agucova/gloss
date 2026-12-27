import type { Page } from "@playwright/test";

import {
	type CliHandle,
	createTmpConfigDir,
	readConfigFrom,
	spawnCli,
} from "../fixtures/cli";
import { expect, test } from "../fixtures/web";

async function openConsentScreen(cli: CliHandle, page: Page): Promise<void> {
	const [, url] = await cli.waitForStdout(/visit:\s*(https?:\/\/\S+)/);
	if (!url) throw new Error("The CLI printed no sign-in address");
	await page.goto(url);
	await expect(
		page.getByRole("heading", { name: /let the gloss command line/i })
	).toBeVisible();
}

test("approving a login saves a key that works", async ({
	newUser,
	signIn,
}) => {
	const ada = await newUser("Ada");
	const configDir = createTmpConfigDir();
	const login = spawnCli(["auth", "login", "--no-browser"], { configDir });
	const page = await signIn(ada);
	await openConsentScreen(login, page);
	await page.getByRole("button", { name: "Allow", exact: true }).click();
	expect(await login.waitForExit()).toBe(0);
	await expect(page.getByRole("heading", { name: "Signed in" })).toBeVisible();
	expect(readConfigFrom(configDir).apiKey).toMatch(/^gloss_sk_[0-9a-f]{32}$/);

	const whoami = spawnCli(["auth", "whoami"], { configDir });
	expect(await whoami.waitForExit()).toBe(0);
	expect(whoami.stdout()).toContain(ada.email);

	const logout = spawnCli(["auth", "logout"], { configDir });
	expect(await logout.waitForExit()).toBe(0);
	expect(readConfigFrom(configDir).apiKey).toBeUndefined();
});

test("denying a login saves nothing", async ({ newUser, signIn }) => {
	const configDir = createTmpConfigDir();
	const login = spawnCli(["auth", "login", "--no-browser"], { configDir });
	const page = await signIn(await newUser("Ada"));
	await openConsentScreen(login, page);
	await page.getByRole("button", { name: "Don't allow" }).click();
	expect(await login.waitForExit()).not.toBe(0);
	expect(login.stderr()).toMatch(/denied/i);
	expect(readConfigFrom(configDir).apiKey).toBeUndefined();
});
