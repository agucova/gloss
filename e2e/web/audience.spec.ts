/**
 * Each saved page keeps its own audience: scenario 21 of
 * docs/curius-experience.md.
 */

import type { TestUser } from "../fixtures/backend";

import { api } from "../../convex/_generated/api";
import { connectCurius, curius } from "../fixtures/curius";
import { befriend } from "../fixtures/data";
import { expect, test } from "../fixtures/web";

type Visibility = "private" | "friends" | "public";

const save = (user: TestUser, title: string, visibility?: Visibility) =>
	user.client.mutation(api.bookmarks.create, {
		url: `https://example.com/${encodeURIComponent(title)}`,
		title,
		visibility,
	});

const setDefault = (user: TestUser, bookmarksVisibility: Visibility) =>
	user.client.mutation(api.users.updateSettings, { bookmarksVisibility });

async function audiences(user: TestUser) {
	const { page } = await user.client.query(api.bookmarks.list, {
		paginationOpts: { numItems: 50, cursor: null },
	});
	return Object.fromEntries(
		page.map(({ title, visibility }) => [title, visibility])
	);
}

test("21: changing the default leaves every saved page as it was", async ({
	newUser,
	signIn,
}) => {
	const [ada, ben, eve] = await Promise.all([
		newUser("Ada"),
		newUser("Ben"),
		newUser("Eve"),
	]);
	await befriend(ada, ben);
	await ada.client.mutation(api.users.updateSettings, {
		profileVisibility: "public",
	});
	await setDefault(ada, "friends");
	await save(ada, "Mine alone", "private");
	await save(ada, "Chosen for friends", "friends");
	await save(ada, "Friends by default");
	await save(ada, "For everyone", "public");
	const before = {
		"Mine alone": "private",
		"Chosen for friends": "friends",
		"Friends by default": "friends",
		"For everyone": "public",
	};

	const seenBy = async (user: TestUser) => {
		const page = await signIn(user);
		await page.goto(`/u/${ada.username}`);
		await page.getByRole("tab", { name: "Saved pages" }).click();
		await expect(page.getByText("For everyone")).toBeVisible();
		const titles = [];
		for (const title of Object.keys(before)) {
			if (await page.getByText(title).isVisible()) titles.push(title);
		}
		await page.context().close();
		return titles;
	};
	for (const setting of ["public", "private", "friends"] as const) {
		await setDefault(ada, setting);
		expect(await audiences(ada)).toEqual(before);
	}
	await setDefault(ada, "public");
	expect(await seenBy(ben)).toEqual([
		"Chosen for friends",
		"Friends by default",
		"For everyone",
	]);
	expect(await seenBy(eve)).toEqual(["For everyone"]);
});

test("21: changing existing pages counts them, moves only those, and sends nothing", async ({
	newUser,
}) => {
	const ada = await newUser("Ada");
	await connectCurius(ada, {
		savingToCurius: true,
		sendNewSaves: true,
		timings: { graceMs: 0 },
	});
	await setDefault(ada, "public");
	await save(ada, "Mine alone", "private");
	await save(ada, "Friends one", "friends");
	await save(ada, "Friends two", "friends");
	expect(
		await ada.client.query(api.bookmarks.audienceCounts, {})
	).toMatchObject({
		private: { pages: 1 },
		friends: { pages: 2 },
		public: { pages: 0 },
	});

	await ada.client.mutation(api.bookmarks.changeAudience, {
		from: ["friends"],
		to: "public",
	});
	await expect
		.poll(() => audiences(ada))
		.toEqual({
			"Mine alone": "private",
			"Friends one": "public",
			"Friends two": "public",
		});
	expect(
		await ada.client.query(api.bookmarks.audienceCounts, {})
	).toMatchObject({
		private: { pages: 1 },
		friends: { pages: 0 },
		public: { pages: 2 },
	});

	// A page that is sent shows that the others would have gone by now.
	const control = "https://example.com/control";
	await ada.client.mutation(api.bookmarks.create, {
		url: control,
		toCurius: true,
	});
	const written = async () =>
		(await curius(ada)).writes.map(({ input }) => input.url);
	await expect.poll(written).toContain(control);
	expect(await written()).toEqual([control]);
});

test("21: the bulk change in settings names its count, and Cancel changes nothing", async ({
	newUser,
	signIn,
}) => {
	const ada = await newUser("Ada");
	await save(ada, "Mine alone", "private");
	await save(ada, "Friends one", "friends");
	await save(ada, "Friends two", "friends");
	await save(ada, "For everyone", "public");
	const before = await audiences(ada);
	const page = await signIn(ada);
	await page.goto("/settings");

	const open = async () => {
		await page
			.getByRole("button", { name: "Change pages you've already saved" })
			.click();
		await page.getByRole("button", { name: /^Only me/ }).click();
	};
	await open();
	const confirm = page.getByRole("alertdialog", {
		name: "Make 3 saved pages visible only to you?",
	});
	await expect(confirm).toContainText(
		"1 is now seen by anyone, and 2 by your Gloss friends."
	);
	await confirm.getByRole("button", { name: "Cancel" }).click();
	await expect(confirm).toHaveCount(0);
	expect(await audiences(ada)).toEqual(before);

	await open();
	await confirm.getByRole("button", { name: "Hide 3 pages" }).click();
	await expect
		.poll(async () => Object.values(await audiences(ada)))
		.toEqual(["private", "private", "private", "private"]);
});
