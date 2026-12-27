import { addBookmark, addHighlight } from "../fixtures/data";
import { expect, test } from "../fixtures/web";

test("a bookmark moves through read later and stays in the library", async ({
	newUser,
	signIn,
}) => {
	const ada = await newUser("Ada");
	await addBookmark(ada, {
		url: "https://example.com/a",
		title: "First essay",
	});
	await addBookmark(ada, {
		url: "https://example.com/b",
		title: "Second essay",
	});
	const page = await signIn(ada);

	await page.goto("/library");
	const row = page.getByRole("listitem").filter({ hasText: "First essay" });
	await row.hover();
	await row.getByRole("button", { name: "Add to Read later" }).click();
	await expect(
		row.getByRole("button", { name: "Remove from Read later" })
	).toBeAttached();

	// Only the marked page appears, both here and on the homepage.
	await page.goto("/read-later");
	await expect(page.getByRole("link", { name: /First essay/ })).toBeVisible();
	await expect(page.getByText("Second essay")).toHaveCount(0);

	await page.goto("/");
	const markRead = page.getByRole("button", {
		name: "Mark First essay as read",
	});
	await page.getByRole("link", { name: /First essay/ }).hover();
	await markRead.click();
	await expect(markRead).toHaveCount(0);

	await page.goto("/library");
	await expect(page.getByRole("link", { name: /First essay/ })).toBeVisible();
});

test("the library filters by kind, tag and search", async ({
	newUser,
	signIn,
}) => {
	const ada = await newUser("Ada");
	await addBookmark(ada, {
		url: "https://example.com/a",
		title: "Tagged essay",
		tags: ["epistemics"],
	});
	await addBookmark(ada, {
		url: "https://example.com/b",
		title: "Plain essay",
	});
	await addHighlight(
		ada,
		"https://example.com/c",
		"A memorable sentence",
		"private"
	);
	const page = await signIn(ada);
	const tagged = page.getByRole("link", { name: /Tagged essay/ });
	const plain = page.getByRole("link", { name: /Plain essay/ });
	const sentence = page.getByText("A memorable sentence");
	const show = page.getByRole("group", { name: "Show" });

	await page.goto("/library");
	await expect(tagged).toBeVisible();
	await expect(plain).toBeVisible();
	await expect(sentence).toBeVisible();

	await show.getByRole("button", { name: "Highlights" }).click();
	await expect(tagged).toHaveCount(0);
	await expect(sentence).toBeVisible();

	await show.getByRole("button", { name: "Bookmarks" }).click();
	const tag = page.getByRole("button", { name: /epistemics/ });
	await tag.click();
	await expect(plain).toHaveCount(0);
	await expect(tagged).toBeVisible();
	await tag.click();
	await expect(plain).toBeVisible();

	await show.getByRole("button", { name: "All" }).click();
	await page
		.getByRole("textbox", { name: "Search your library" })
		.fill("memorable");
	await expect(tagged).toHaveCount(0);
	await expect(sentence).toBeVisible();
});

test("an empty library says how to fill it", async ({ newUser, signIn }) => {
	const page = await signIn(await newUser("Ada"));
	await page.goto("/library");
	await expect(page.getByText("Nothing saved yet")).toBeVisible();
});
