import { randomUUID } from "node:crypto";

import { api } from "../../convex/_generated/api";
import {
	addBookmark,
	addHighlight,
	befriend,
	requestFriend,
	userId,
} from "../fixtures/data";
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

test("the page most friends marked leads, and never one that only one did", async ({
	newUser,
	signIn,
}) => {
	const [ada, ben, cleo] = await Promise.all([
		newUser("Ada"),
		newUser("Ben"),
		newUser("Cleo"),
	]);
	await Promise.all([befriend(ada, ben), befriend(ada, cleo)]);
	const shared = "An evaluation is only as good as the decision behind it";
	await addHighlight(ben, "https://example.com/both", shared, "friends");
	await addHighlight(cleo, "https://example.com/both", `${shared}.`, "friends");
	await addHighlight(
		ben,
		"https://example.com/only-ben",
		"Marked by Ben alone",
		"friends"
	);

	const page = await signIn(ada);
	await page.goto("/");
	const pages = page.getByRole("article");
	await expect(pages).toHaveCount(2);
	await expect(pages.first()).toContainText(shared);
	await expect(pages.first().getByText(/ marked this$/)).toBeVisible();
	for (const friend of [ben, cleo]) {
		await expect(
			pages.first().getByRole("link", { name: friend.name })
		).toBeVisible();
	}
	await expect(pages.last().getByText(/ marked this$/)).toHaveCount(0);

	// `j` moves between pages, from any of them.
	await page.keyboard.press("j");
	await page.keyboard.press("j");
	await expect(
		pages.last().getByRole("heading").getByRole("link")
	).toBeFocused();
});

test("replies, mentions and requests wait under For you", async ({
	newUser,
	signIn,
}) => {
	const [ada, ben, cleo] = await Promise.all([
		newUser("Ada"),
		newUser("Ben"),
		newUser("Cleo"),
	]);
	await befriend(ada, ben);
	const highlight = await addHighlight(
		ada,
		"https://example.com/mine",
		"Something Ada marked",
		"friends"
	);
	await ben.client.mutation(api.comments.create, {
		highlightId: highlight._id,
		content: `@${ada.name} have you tried this?`,
		mentionedUserIds: [await userId(ada)],
	});
	await requestFriend(cleo, ada);

	const page = await signIn(ada);
	await page.goto("/");
	await expect(page.getByText("have you tried this?")).toBeVisible();
	await page
		.getByRole("button", { name: `Dismiss what ${ben.name} wrote` })
		.click();
	await expect(page.getByText("have you tried this?")).toHaveCount(0);

	await page.getByRole("button", { name: `Accept ${cleo.name}` }).click();
	await expect(
		page.getByText(`You and ${cleo.name} are friends now.`)
	).toBeVisible();
	await expect(page.getByRole("heading", { name: "For you" })).toHaveCount(0);
});

test("a page marked as read can be put back", async ({ newUser, signIn }) => {
	const ada = await newUser("Ada");
	await addBookmark(ada, {
		url: "https://example.com/later",
		title: "For later",
		tags: ["to-read"],
	});
	const page = await signIn(ada);
	await page.goto("/");
	const link = page.getByRole("link", { name: "For later" });
	await link.hover();
	await page.getByRole("button", { name: "Mark For later as read" }).click();
	await expect(link).toHaveCount(0);
	await page.getByRole("button", { name: "Undo" }).click();
	await expect(link).toBeVisible();
});

test("search lines passages up, lists pages, and works from the keyboard", async ({
	newUser,
	signIn,
}) => {
	const ada = await newUser("Ada");
	const word = `quokka${randomUUID().slice(0, 6)}`;
	const passages = [
		`Every ${word} is unreasonably cheerful`,
		`Nobody expected the ${word} to win`,
	];
	await addHighlight(ada, "https://example.com/a", passages[0]!, "private");
	await addHighlight(ada, "https://example.com/b", passages[1]!, "private");
	await addBookmark(ada, {
		url: "https://example.com/c",
		title: `A field guide to the ${word}`,
	});
	const page = await signIn(ada);
	await page.goto("/");
	await expect(
		page.getByRole("heading", { name: "Your latest highlights" })
	).toBeVisible();

	await page.keyboard.press("/");
	const search = page.getByRole("searchbox");
	await expect(search).toBeFocused();
	await search.fill(word);
	// A row's link reads as the whole passage, though its start may be cut off.
	const rows = passages.map((name) => page.getByRole("link", { name }));
	await expect(rows[0]!).toBeVisible();
	await expect(rows[1]!).toBeVisible();
	const lefts = await page
		.locator("mark")
		.filter({ hasText: word })
		.evaluateAll((marks) =>
			marks.slice(0, 2).map((mark) => mark.getBoundingClientRect().left)
		);
	expect(lefts[0]).toBeCloseTo(lefts[1]!, 0);
	await expect(
		page.getByRole("link", { name: `A field guide to the ${word}` })
	).toBeVisible();

	await search.press("ArrowDown");
	await expect(rows[0]!.or(rows[1]!).and(page.locator(":focus"))).toBeVisible();
	await page.keyboard.press("ArrowUp");
	await expect(search).toBeFocused();

	await search.fill("zzzzqqqq");
	await expect(
		page.getByRole("heading", { name: "Nothing with “zzzzqqqq”" })
	).toBeVisible();

	await search.press("Escape");
	await expect(
		page.getByRole("heading", { name: "Your latest highlights" })
	).toBeVisible();
});
