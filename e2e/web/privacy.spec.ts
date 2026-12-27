import { api } from "../../convex/_generated/api";
import { addBookmark, addHighlight, befriend, userId } from "../fixtures/data";
import { expect, test } from "../fixtures/web";

const ESSAY = "https://example.com/essay";

test("a profile shows each viewer only what they may see", async ({
	newUser,
	signIn,
	page: visitorPage,
}) => {
	const [owner, friend, stranger] = await Promise.all([
		newUser("Owner"),
		newUser("Friend"),
		newUser("Stranger"),
	]);
	await befriend(owner, friend);
	await addHighlight(owner, ESSAY, "A public thought", "public");
	await addHighlight(owner, ESSAY, "A thought for friends", "friends");
	await addHighlight(owner, ESSAY, "A private thought", "private");

	const [friendPage, strangerPage] = await Promise.all([
		signIn(friend),
		signIn(stranger),
	]);
	const profile = `/u/${owner.username}`;
	await Promise.all([
		friendPage.goto(profile),
		strangerPage.goto(profile),
		visitorPage.goto(profile),
	]);

	await expect(friendPage.getByText("A thought for friends")).toBeVisible();
	await expect(friendPage.getByText("A public thought")).toBeVisible();
	await expect(friendPage.getByText("A private thought")).toHaveCount(0);

	for (const page of [strangerPage, visitorPage]) {
		await expect(page.getByText("A public thought")).toBeVisible();
		await expect(page.getByText("A thought for friends")).toHaveCount(0);
		await expect(page.getByText("A private thought")).toHaveCount(0);
	}
});

test("removing a friend hides what was shared with them", async ({
	newUser,
	signIn,
}) => {
	const [owner, friend] = await Promise.all([
		newUser("Owner"),
		newUser("Friend"),
	]);
	await befriend(owner, friend);
	await addHighlight(owner, ESSAY, "A thought for friends", "friends");

	const page = await signIn(friend);
	await page.goto(`/u/${owner.username}`);
	await expect(page.getByText("A thought for friends")).toBeVisible();

	await owner.client.mutation(api.friendships.removeFriend, {
		targetUserId: await userId(friend),
	});
	await expect(page.getByText("A thought for friends")).toHaveCount(0);
});

for (const visibility of ["private", "friends"] as const) {
	test(`a ${visibility} profile looks missing to a stranger but not to its owner`, async ({
		newUser,
		signIn,
	}) => {
		const [owner, stranger] = await Promise.all([
			newUser("Owner"),
			newUser("Stranger"),
		]);
		await owner.client.mutation(api.users.updateSettings, {
			profileVisibility: visibility,
		});
		const [ownerPage, strangerPage] = await Promise.all([
			signIn(owner),
			signIn(stranger),
		]);

		await strangerPage.goto(`/u/${owner.username}`);
		await expect(
			strangerPage.getByRole("heading", { name: /isn't available/ })
		).toBeVisible();
		await expect(strangerPage.getByText(owner.name)).toHaveCount(0);

		await ownerPage.goto(`/u/${owner.username}`);
		await expect(
			ownerPage.getByRole("heading", { level: 1, name: owner.name })
		).toBeVisible();
	});
}

test("making bookmarks private removes them from the profile", async ({
	newUser,
	signIn,
}) => {
	const [owner, stranger] = await Promise.all([
		newUser("Owner"),
		newUser("Stranger"),
	]);
	await addBookmark(owner, {
		url: ESSAY,
		title: "A saved essay",
		visibility: "public",
	});
	const page = await signIn(stranger);

	await page.goto(`/u/${owner.username}`);
	await page.getByRole("tab", { name: "Saved pages" }).click();
	await expect(page.getByText("A saved essay")).toBeVisible();

	await owner.client.mutation(api.bookmarks.changeAudience, {
		from: ["friends", "public"],
		to: "private",
	});
	await expect(page.getByText("A saved essay")).toHaveCount(0);

	const profile = await stranger.client.query(api.users.getByUsername, {
		username: owner.username,
	});
	expect(profile).toMatchObject({ bookmarkCount: 0 });
});
