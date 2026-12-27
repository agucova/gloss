import { befriend, requestFriend } from "../fixtures/data";
import { expect, test } from "../fixtures/web";

test("one person finds another, asks, and is accepted", async ({
	newUser,
	signIn,
}) => {
	const [ada, ben] = await Promise.all([newUser("Ada"), newUser("Ben")]);
	const [adaPage, benPage] = await Promise.all([signIn(ada), signIn(ben)]);

	await adaPage.goto("/friends");
	await adaPage
		.getByRole("searchbox", { name: "Find people" })
		.fill(ben.username);
	await adaPage
		.getByRole("button", { name: `Add friend: ${ben.name}` })
		.click();
	await expect(
		adaPage.getByRole("button", { name: `Cancel request: ${ben.name}` })
	).toBeVisible();

	await benPage.goto("/");
	await benPage
		.getByRole("navigation", { name: "Main" })
		.getByRole("link", { name: /people.*1/i })
		.click();
	await benPage.getByRole("button", { name: `Accept: ${ada.name}` }).click();
	await expect(
		benPage.getByRole("button", { name: `More about ${ada.name}` })
	).toBeVisible();

	// Ada's page updates without a reload.
	await expect(
		adaPage.getByRole("button", { name: `Friends: ${ben.name}` })
	).toBeVisible();
});

test("a request can be declined", async ({ newUser, signIn }) => {
	const [ada, ben] = await Promise.all([newUser("Ada"), newUser("Ben")]);
	await requestFriend(ada, ben);

	const page = await signIn(ben);
	await page.goto("/friends");
	const decline = page.getByRole("button", { name: `Decline: ${ada.name}` });
	await decline.click();
	await expect(decline).toHaveCount(0);

	await page.goto(`/u/${ada.username}`);
	await expect(
		page.getByRole("button", { name: `Add friend: ${ada.name}` })
	).toBeVisible();
});

test("a sent request can be cancelled", async ({ newUser, signIn }) => {
	const [ada, ben] = await Promise.all([newUser("Ada"), newUser("Ben")]);
	await requestFriend(ada, ben);

	const page = await signIn(ada);
	await page.goto(`/u/${ben.username}`);
	await page
		.getByRole("button", { name: `Cancel request: ${ben.name}` })
		.click();
	await expect(
		page.getByRole("button", { name: `Add friend: ${ben.name}` })
	).toBeVisible();
});

test("a friend can be removed", async ({ newUser, signIn }) => {
	const [ada, ben] = await Promise.all([newUser("Ada"), newUser("Ben")]);
	await befriend(ada, ben);

	const page = await signIn(ada);
	await page.goto(`/u/${ben.username}`);
	await page.getByRole("button", { name: `Friends: ${ben.name}` }).click();
	await page.getByRole("menuitem", { name: "Remove friend" }).click();
	await page
		.getByRole("alertdialog")
		.getByRole("button", { name: "Remove friend" })
		.click();
	await expect(
		page.getByRole("button", { name: `Add friend: ${ben.name}` })
	).toBeVisible();
});

test("search matches a whole email address and never shows one", async ({
	newUser,
	signIn,
}) => {
	const [ada, ben] = await Promise.all([newUser("Ada"), newUser("Ben")]);
	const page = await signIn(ada);
	await page.goto("/friends");
	const search = page.getByRole("searchbox", { name: "Find people" });

	await search.fill(ben.email);
	await expect(
		page.getByRole("button", { name: `Add friend: ${ben.name}` })
	).toBeVisible();
	await expect(page.getByText(ben.email)).toHaveCount(0);

	await search.fill("gloss.test");
	await expect(page.getByText(/we couldn't find/i)).toBeVisible();
});
