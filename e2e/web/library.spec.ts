import { api } from "../../convex/_generated/api";
import { connectCurius } from "../fixtures/curius";
import {
	addBookmark,
	addHighlight,
	befriend,
	highlightsOn,
} from "../fixtures/data";
import { expect, test } from "../fixtures/web";

const PAGE = "https://example.com/essay";

test("a page moves through the reading list and stays in the library", async ({
	newUser,
	signIn,
}) => {
	const ada = await newUser("Ada");
	await addBookmark(ada, { url: PAGE, title: "First essay" });
	await addBookmark(ada, { url: `${PAGE}/2`, title: "Second essay" });
	const page = await signIn(ada);
	const first = page.getByRole("article").filter({ hasText: "First essay" });
	const second = page.getByRole("link", { name: "Second essay" });

	await page.goto("/library");
	await first.hover();
	const readLater = first.getByRole("button", { name: "Read later" });
	await readLater.click();
	await expect(readLater).toHaveAttribute("aria-pressed", "true");

	await page
		.getByRole("navigation", { name: "Library" })
		.getByRole("link", { name: "To read" })
		.click();
	await expect(first).toBeVisible();
	await expect(second).toHaveCount(0);

	const markRead = first.getByRole("button", { name: "Mark as read" });
	await first.hover();
	await markRead.click();
	await expect(first).toHaveCount(0);
	await page.getByRole("button", { name: "Undo" }).click();
	await expect(first).toBeVisible();
	await first.hover();
	await markRead.click();
	await expect(first).toHaveCount(0);

	await page.goto("/library");
	await expect(first).toBeVisible();
	await expect(second).toBeVisible();
});

test("a row shows the reader's own passages, and friends' only when asked", async ({
	newUser,
	signIn,
}) => {
	const [ada, ben] = await Promise.all([newUser("Ada"), newUser("Ben")]);
	await befriend(ada, ben);
	await addBookmark(ada, { url: PAGE, title: "Marked by both" });
	for (const text of ["Ada marked this", "And this as well", "And a third"]) {
		await addHighlight(ada, PAGE, text, "friends");
	}
	await addHighlight(ben, PAGE, "Ben marked that", "friends");
	await addHighlight(ada, `${PAGE}/unsaved`, "Never saved", "private");
	const page = await signIn(ada);
	await page.goto("/library");

	// One row for a page, however many ways it was kept.
	const both = page.getByRole("article").filter({ hasText: "Marked by both" });
	await expect(both).toHaveCount(1);
	await expect(page.getByRole("article")).toHaveCount(2);
	await expect(page.getByText("Ben marked that")).toHaveCount(0);

	await both.getByRole("button", { name: /^2 more/ }).click();
	for (const text of ["Ada marked this", "And this as well", "And a third"]) {
		await expect(both.getByRole("link", { name: text })).toBeVisible();
	}

	await page.getByRole("switch", { name: "Friends' highlights too" }).click();
	await expect(both.getByText("Ben marked that")).toBeVisible();
	await expect(both.getByText(ben.name)).toBeVisible();
	await page.reload();
	await expect(both.getByText("Ben marked that")).toBeVisible();

	const unsaved = page.getByRole("article").filter({ hasText: "Never saved" });
	await expect(unsaved.getByText("Only me")).toBeAttached();
	await expect(unsaved.getByRole("checkbox")).toHaveCount(0);
});

test("deleting a page says its highlights are kept, and can take them too", async ({
	newUser,
	signIn,
}) => {
	const ada = await newUser("Ada");
	await addBookmark(ada, { url: PAGE, title: "Soon gone", tags: ["keep"] });
	const texts = ["First line", "Second line", "Third line"];
	for (const text of texts) await addHighlight(ada, PAGE, text, "friends");
	const page = await signIn(ada);
	await page.goto("/library");
	const row = page.getByRole("article");
	const remove = async () => {
		await row.hover();
		await row.getByRole("button", { name: "More", exact: true }).click();
		await page.getByRole("menuitem", { name: "Delete" }).click();
		await expect(
			page.getByText("Page removed. Its 3 highlights are kept.")
		).toBeVisible();
	};
	const undo = page.getByRole("button", { name: "Undo" });
	const expectWhole = async () => {
		await expect(row.getByRole("checkbox")).toHaveCount(1);
		await expect(row.getByRole("link", { name: "keep" })).toBeVisible();
		await expect(row.getByRole("button", { name: /^2 more/ })).toBeVisible();
	};

	await remove();
	await expect(row.getByRole("checkbox")).toHaveCount(0);
	await undo.click();
	await expectWhole();

	// Undo after the second step brings back the page as well.
	await remove();
	await page.getByRole("button", { name: "Delete them too" }).click();
	await expect(row).toHaveCount(0);
	await expect(
		page.getByText("Deleted the page and its 3 highlights.")
	).toBeVisible();
	// The first message is still fading out.
	await expect(undo).toHaveCount(1);
	await undo.click();
	await expectWhole();
	expect(await highlightsOn(ada, PAGE)).toHaveLength(3);

	await remove();
	await page.getByRole("button", { name: "Delete them too" }).click();
	await expect(row).toHaveCount(0);
	await page.mouse.move(0, 0);
	await expect
		.poll(async () => (await highlightsOn(ada, PAGE)).length, {
			timeout: 15_000,
		})
		.toBe(0);
	await page.reload();
	await expect(page.getByText(/passages you highlight/)).toBeVisible();
});

test("a page the popup saved says who will see it, and when", async ({
	newUser,
	signIn,
}) => {
	const ada = await newUser("Ada");
	// The hold lasts as long as the wait before anything goes to Curius.
	await connectCurius(ada, {
		savingToCurius: true,
		sendNewSaves: true,
		timings: { graceMs: 20_000 },
	});
	const save = (title: string, toCurius: boolean) =>
		ada.client.mutation(api.bookmarks.create, {
			url: `${PAGE}/${title}`,
			title,
			visibility: "friends",
			toCurius,
			hold: true,
		});
	await save("For friends", false);
	await save("For both", true);
	const page = await signIn(ada);
	await page.goto("/library");
	const row = (title: string) =>
		page.getByRole("article").filter({ hasText: title });
	await expect(row("For friends")).toContainText(
		/Only me until \d.*, then Gloss friends/
	);
	await expect(row("For both")).toContainText(
		/Only me until \d.*, then Friends and Curius/
	);

	// The menu marks what it is meant to be, and a choice replaces that.
	const openMenu = async (title: string) => {
		await row(title).hover();
		await row(title).getByRole("button", { name: "More", exact: true }).click();
	};
	await openMenu("For friends");
	await expect(
		page.getByRole("menuitem", { name: /Gloss friends/ }).getByLabel("Current")
	).toBeVisible();
	await page.getByRole("menuitem", { name: "Only me" }).click();
	await expect(row("For friends")).not.toContainText("until");
	await expect(row("For friends").getByText("Only me")).toBeAttached();

	// Then it says so no longer, without a reload.
	await expect(row("For both")).not.toContainText("until", { timeout: 30_000 });
	await expect(row("For both").getByText("Only me")).toHaveCount(0);
	await expect(row("For friends").getByText("Only me")).toBeAttached();
});

test("search in the library finds the reader's own things only", async ({
	newUser,
	signIn,
}) => {
	const [ada, ben] = await Promise.all([newUser("Ada"), newUser("Ben")]);
	await befriend(ada, ben);
	await addBookmark(ada, { url: `${PAGE}/a`, title: "Gardens in winter" });
	await addHighlight(
		ada,
		`${PAGE}/b`,
		"Winter keeps its own counsel",
		"private"
	);
	await addBookmark(ada, { url: `${PAGE}/c`, title: "Unrelated" });
	await addHighlight(ben, `${PAGE}/d`, "Ben's winter passage", "friends");
	const page = await signIn(ada);
	const field = page.getByPlaceholder("Find anything");

	for (const route of ["/library", "/read-later"]) {
		await page.goto(route);
		await expect(field).toBeVisible();
		await page.keyboard.press("/");
		await expect(field).toBeFocused();
		await page.keyboard.type("winter");
		await expect(
			page.getByRole("link", { name: "Gardens in winter" })
		).toBeVisible();
		await expect(
			page.getByRole("link", { name: /Winter keeps its own counsel/ })
		).toBeVisible();
		await expect(page.getByText("Ben's winter passage")).toHaveCount(0);
		await expect(page.getByText("Unrelated")).toHaveCount(0);
	}

	// Clearing brings the list back.
	await page.goto("/library");
	await field.fill("winter");
	await expect(page.getByText("Unrelated")).toHaveCount(0);
	await field.press("Escape");
	await expect(page.getByText("Unrelated")).toBeVisible();
});

test("several pages change audience, tags or go at once", async ({
	newUser,
	signIn,
}) => {
	const ada = await newUser("Ada");
	for (const title of ["One", "Two", "Three"]) {
		await addBookmark(ada, { url: `${PAGE}/${title}`, title });
	}
	const page = await signIn(ada);
	await page.goto("/library");
	const row = (title: string) =>
		page
			.getByRole("article")
			.filter({ has: page.getByRole("link", { name: title, exact: true }) });
	const bar = page.getByRole("toolbar", { name: "Selected pages" });

	await row("One").hover();
	await page.getByRole("checkbox", { name: "Select One" }).check();
	await page.getByRole("checkbox", { name: "Select Two" }).check();
	await expect(bar).toContainText("2 selected");

	await bar.getByRole("button", { name: "Who can see them" }).click();
	await page.getByRole("menuitem", { name: "Only me" }).click();
	const hide = page.getByRole("alertdialog", {
		name: "Make 2 saved pages visible only to you?",
	});
	await hide.getByRole("button", { name: "Hide 2 pages" }).click();
	await expect(hide).toHaveCount(0);
	await expect(row("One").getByText("Only me")).toBeAttached();
	await expect(row("Two").getByText("Only me")).toBeAttached();
	await expect(row("Three").getByText("Only me")).toHaveCount(0);
	await expect(bar).toHaveCount(0);

	// The keys go on from the row that was selected last: select the one above
	// it, and then that row itself.
	const title = (name: string) =>
		row(name).getByRole("link", { name, exact: true });
	await expect(title("Two")).toBeFocused();
	await page.keyboard.press("k");
	await expect(title("Three")).toBeFocused();
	await page.keyboard.press("x");
	await page.keyboard.press("j");
	await page.keyboard.press("x");
	await expect(bar).toContainText("2 selected");
	await bar.getByRole("button", { name: "Tag" }).click();
	await page.getByRole("combobox", { name: "Add a tag" }).fill("both");
	await page.keyboard.press("Enter");
	await expect(
		page.getByRole("article").getByRole("link", { name: "both" })
	).toHaveCount(2);
	// The keys go on from the row that was selected last.
	await expect(bar).toHaveCount(0);
	await expect(
		page.getByRole("article").nth(1).locator("a").first()
	).toBeFocused();
	await page.getByRole("button", { name: "Undo" }).click();
	await expect(
		page.getByRole("article").getByRole("link", { name: "both" })
	).toHaveCount(0);

	await row("Three").hover();
	await page.getByRole("checkbox", { name: "Select Three" }).check();
	await bar.getByRole("button", { name: "Delete" }).click();
	await page
		.getByRole("alertdialog", { name: "Delete 1 page from Gloss?" })
		.getByRole("button", { name: "Delete 1 page" })
		.click();
	await expect(row("Three")).toHaveCount(0);
	await expect(page.getByRole("article")).toHaveCount(2);
});

test("tags filter, rename, merge and come back", async ({
	newUser,
	signIn,
}) => {
	const ada = await newUser("Ada");
	const save = (title: string, tags: string[]) =>
		addBookmark(ada, { url: `${PAGE}/${title}`, title, tags });
	await save("One", ["econ"]);
	await save("Two", ["economics"]);
	await save("Three", ["econ", "economics"]);
	const page = await signIn(ada);
	const tags = async () =>
		Object.fromEntries(
			(await ada.client.query(api.bookmarks.listTags, {}))
				.filter((tag) => !tag.isSystem && tag.bookmarkCount > 0)
				.map((tag) => [tag.name, tag.bookmarkCount])
		);

	await page.goto("/library");
	const side = page.getByRole("navigation", { name: "Tags" });
	await side.getByRole("link", { name: /^econ / }).click();
	await expect(page.getByRole("article")).toHaveCount(2);
	await expect(page.getByRole("link", { name: "Two" })).toHaveCount(0);

	// A taken name becomes an offer to merge.
	await side.getByRole("link", { name: "All tags" }).click();
	await page
		.getByRole("button", { name: "More for econ", exact: true })
		.click();
	await page.getByRole("menuitem", { name: "Rename" }).click();
	await page
		.getByRole("textbox", { name: "New name for econ" })
		.fill("economics");
	await page.keyboard.press("Enter");
	const merge = page.getByRole("alertdialog", {
		name: "“economics” already exists. Merge them?",
	});
	await merge.getByRole("button", { name: "Merge" }).click();
	await expect(
		page.getByText("Merged into “economics”. Changed 2 pages.")
	).toBeVisible();
	await expect.poll(tags).toEqual({ economics: 3 });
	await page.getByRole("button", { name: "Undo" }).click();
	await expect.poll(tags).toEqual({ econ: 2, economics: 2 });

	await page
		.getByRole("button", { name: "More for econ", exact: true })
		.click();
	await page.getByRole("menuitem", { name: "Delete" }).click();
	await expect.poll(tags).toEqual({ economics: 2 });
	await page.getByRole("button", { name: "Undo" }).last().click();
	await expect.poll(tags).toEqual({ econ: 2, economics: 2 });
});

test("empty lists say what goes in them", async ({ newUser, signIn }) => {
	const page = await signIn(await newUser("Ada"));
	for (const [route, sentence] of [
		["/library", "Pages you save and passages you highlight will be here."],
		["/read-later", /wait here until you get to them/],
		["/tags", /You have no tags yet/],
		["/library?tag=gone", "None of your pages are tagged “gone”."],
	] as const) {
		await page.goto(route);
		await expect(page.getByText(sentence)).toBeVisible();
	}
});
