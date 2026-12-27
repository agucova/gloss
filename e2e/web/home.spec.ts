import { addBookmark, addHighlight, befriend } from "../fixtures/data";
import { expect, test } from "../fixtures/web";

test("the homepage shows friends' activity and your own things", async ({
	newUser,
	signIn,
}) => {
	const [ada, ben] = await Promise.all([newUser("Ada"), newUser("Ben")]);
	await befriend(ada, ben);
	await addHighlight(
		ben,
		"https://example.com/shared",
		"Something Ben marked",
		"friends"
	);
	await addHighlight(
		ben,
		"https://example.com/secret",
		"Something Ben kept",
		"private"
	);
	await addHighlight(
		ada,
		"https://example.com/mine",
		"Something Ada marked",
		"private"
	);
	await addBookmark(ada, {
		url: "https://example.com/later",
		title: "For later",
		tags: ["to-read"],
	});
	await addBookmark(ada, {
		url: "https://example.com/saved",
		title: "Just saved",
	});

	const page = await signIn(ada);
	await page.goto("/");
	await expect(page.getByText("Something Ben marked")).toBeVisible();
	await expect(page.getByText(ben.name).first()).toBeVisible();
	await expect(page.getByText("Something Ada marked")).toBeVisible();
	await expect(page.getByRole("link", { name: /For later/ })).toBeVisible();
	await expect(page.getByText("Just saved")).toHaveCount(0);
	await expect(page.getByText("Something Ben kept")).toHaveCount(0);
});

test("someone with no friends is pointed at finding some", async ({
	newUser,
	signIn,
}) => {
	const page = await signIn(await newUser("Ada"));
	await page.goto("/");
	await page.getByRole("link", { name: "Find people you know" }).click();
	await expect(page).toHaveURL(/\/friends$/);
});

test("search covers highlights and bookmarks and clears with Escape", async ({
	newUser,
	signIn,
}) => {
	const ada = await newUser("Ada");
	await addHighlight(
		ada,
		"https://example.com/a",
		"Quokkas are unreasonably cheerful",
		"private"
	);
	await addBookmark(ada, {
		url: "https://example.com/b",
		title: "A field guide to quokkas",
	});
	const page = await signIn(ada);
	await page.goto("/");

	const search = page.getByRole("combobox", { name: /search highlights/i });
	await search.fill("quokkas");
	await expect(page.getByRole("option")).toHaveCount(2);

	await search.fill("zzzzqqqq");
	await expect(page.getByText(/nothing matches/i).first()).toBeVisible();

	await search.press("Escape");
	await expect(
		page.getByRole("heading", { name: "Your highlights" })
	).toBeVisible();
});
