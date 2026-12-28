import type { Page } from "@playwright/test";

import { connectCurius } from "../fixtures/curius";
import { addHighlight, befriend } from "../fixtures/data";
import { expect, test } from "../fixtures/web";

const step = (page: Page, title: string) =>
	page.getByRole("main").getByRole("heading", { name: title });

test("choosing a username never calls it taken on the way", async ({
	newUser,
	signIn,
}) => {
	const ada = await newUser("Ada", false);
	const page = await signIn(ada);
	await page.goto("/welcome");
	await expect(page).toHaveURL(/\/u\/setup/);
	await page.getByLabel("Username").fill(ada.username);
	await expect(page.getByText("Available", { exact: true })).toBeVisible();

	// Everything the page says from here on, however briefly.
	await page.evaluate(() => {
		const seen: string[] = [];
		(window as unknown as { seen: string[] }).seen = seen;
		new MutationObserver(() =>
			seen.push(document.body.textContent ?? "")
		).observe(document.body, {
			childList: true,
			subtree: true,
			characterData: true,
		});
	});
	await page.getByRole("button", { name: "Claim username" }).click();
	await expect(step(page, "Add the extension")).toBeVisible();
	const seen = await page.evaluate(
		() => (window as unknown as { seen: string[] }).seen
	);
	expect(seen.length).toBeGreaterThan(0);
	expect(seen.filter((text) => /taken|isn't available/.test(text))).toEqual([]);
});

test("the welcome page keeps every step, and the homepage leads back to it", async ({
	newUser,
	signIn,
	browserName,
}) => {
	const [ada, ben] = await Promise.all([newUser("Ada"), newUser("Ben")]);
	const page = await signIn(ada);
	await page.goto("/welcome");
	for (const title of [
		"Add the extension",
		"Bring your Curius library",
		"Highlight a sentence",
		"Find friends",
	]) {
		await expect(step(page, title)).toBeVisible();
	}
	// Installing happens in another tab, so this page stays.
	const getIt = page.getByRole("link", { name: /^(Get it from|See how)/ });
	if (browserName === "webkit") {
		// Gloss has no extension for Safari.
		await expect(
			page.getByText("Gloss works in Firefox and Chrome on a computer.")
		).toBeVisible();
		await expect(getIt).toHaveCount(0);
	} else {
		await expect(getIt).toHaveAttribute("target", "_blank");
	}

	await page.getByRole("button", { name: "I don't use Curius" }).click();
	await expect(step(page, "No Curius library (done)")).toBeVisible();

	await page.getByRole("button", { name: "Finish later" }).click();
	await expect(page).toHaveURL("/");
	await expect(
		page.getByText("You haven't finished setting up Gloss.")
	).toBeVisible();
	await page.reload();
	await page.getByRole("link", { name: "Continue" }).click();
	await expect(step(page, "No Curius library (done)")).toBeVisible();
	await page.getByRole("button", { name: "I do use Curius" }).click();
	await expect(step(page, "Bring your Curius library")).toBeVisible();

	// Steps tick themselves off while the page is open.
	await addHighlight(
		ada,
		"https://example.com/first",
		"A first line",
		"private"
	);
	await expect(step(page, "First sentence highlighted (done)")).toBeVisible();
	await befriend(ada, ben);
	await expect(step(page, "You've added a friend (done)")).toBeVisible();

	await page.getByRole("button", { name: "Finish later" }).click();
	await page.getByRole("button", { name: "Dismiss" }).click();
	await page.reload();
	await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible();
	await expect(
		page.getByText("You haven't finished setting up Gloss.")
	).toHaveCount(0);
});

test("an imported library ticks Curius, but not the first highlight", async ({
	newUser,
	signIn,
}) => {
	const ada = await newUser("Ada");
	await connectCurius(ada, {
		library: [{ url: "https://example.com/old", highlights: ["An old line"] }],
	});
	const page = await signIn(ada);
	await page.goto("/welcome");
	await expect(step(page, "Curius connected (done)")).toBeVisible();
	await expect(step(page, "Highlight a sentence")).toBeVisible();
	await expect(
		page.getByRole("link", { name: "See who you follow on Curius" })
	).toBeVisible();
});
