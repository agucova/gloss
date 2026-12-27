import { readFile } from "node:fs/promises";

import { api } from "../../convex/_generated/api";
import { createUser } from "../fixtures/backend";
import { addBookmark, addHighlight, highlightsOn } from "../fixtures/data";
import { expect, test } from "../fixtures/web";

test("settings save as they are changed", async ({ newUser, signIn }) => {
	const ada = await newUser("Ada");
	const page = await signIn(ada);
	await page.goto("/settings");

	const highlights = page.getByRole("combobox", {
		name: "Highlights",
		exact: true,
	});
	await expect(highlights).toHaveValue("friends");
	await highlights.selectOption("private");
	await expect
		.poll(async () => {
			const settings = await ada.client.query(api.users.getSettings, {});
			return settings?.highlightsVisibility;
		})
		.toBe("private");

	await page.reload();
	await expect(highlights).toHaveValue("private");
});

test("an export contains what the user saved", async ({ newUser, signIn }) => {
	const ada = await newUser("Ada");
	await addHighlight(
		ada,
		"https://example.com/a",
		"A line worth keeping",
		"private"
	);
	await addBookmark(ada, { url: "https://example.com/b", title: "A page" });
	const page = await signIn(ada);
	await page.goto("/settings");

	const [download] = await Promise.all([
		page.waitForEvent("download"),
		page.getByRole("button", { name: /export/i }).click(),
	]);
	const contents = await readFile(await download.path(), "utf-8");
	expect(() => JSON.parse(contents)).not.toThrow();
	expect(contents).toContain("A line worth keeping");
	expect(contents).toContain("https://example.com/b");
});

test("deleting an account removes it and signs the user out", async ({
	newUser,
	signIn,
	page: visitorPage,
}) => {
	const ada = await createUser("Ada");
	const ben = await newUser("Ben");
	const url = `https://example.com/${ada.username}`;
	await addHighlight(ada, url, "Soon to be gone", "public");
	const page = await signIn(ada);
	await page.goto("/settings");
	await page.getByRole("button", { name: "Delete account" }).click();

	const dialog = page.getByRole("alertdialog");
	const confirm = dialog.getByRole("button", { name: /delete/i });
	await expect(confirm).toBeDisabled();
	await dialog.getByRole("textbox").fill(ada.username);
	await confirm.click();
	await expect(
		page.getByRole("heading", { level: 1, name: /closely/i })
	).toBeVisible();

	await visitorPage.goto(`/u/${ada.username}`);
	await expect(
		visitorPage.getByRole("heading", { name: /isn't available/ })
	).toBeVisible();
	// Deletion of the user's content may continue in the background.
	await expect
		.poll(async () => {
			await ben.client.mutation(api.users.updateSettings, {
				highlightDisplayFilter: "anyone",
			});
			return (await highlightsOn(ben, url)).length;
		})
		.toBe(0);
});
