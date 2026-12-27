import { WEB_URL } from "../fixtures/backend";
import { addBookmark, addHighlight, befriend } from "../fixtures/data";
import { expect, signIn, test } from "../fixtures/extension";

test("the new tab page asks signed-out people to sign in", async ({
	page,
	extensionId,
}) => {
	await page.goto(`chrome-extension://${extensionId}/newtab.html`);
	await expect(page.getByRole("link", { name: "Sign in" })).toHaveAttribute(
		"href",
		`${WEB_URL}/login`
	);
});

test("the new tab page shows the homepage, with links that leave the extension", async ({
	context,
	page,
	extensionId,
	newUser,
}) => {
	const [ada, ben] = await Promise.all([newUser("Ada"), newUser("Ben")]);
	await befriend(ada, ben);
	await addHighlight(
		ben,
		"https://example.com/shared",
		"Something Ben marked",
		"friends"
	);
	await addBookmark(ada, {
		url: "https://example.com/later",
		title: "For later",
		tags: ["to-read"],
	});
	await signIn(context, ada);

	await page.goto(`chrome-extension://${extensionId}/newtab.html`);
	await expect(page.getByText("Something Ben marked")).toBeVisible();
	await expect(page.getByRole("link", { name: /For later/ })).toBeVisible();

	// A relative link would resolve inside the extension and go nowhere.
	const internal = await page
		.getByRole("link")
		.evaluateAll((links) =>
			links
				.map((link) => (link as HTMLAnchorElement).href)
				.filter((href) => href.startsWith("chrome-extension:"))
		);
	expect(internal).toEqual([]);
});
