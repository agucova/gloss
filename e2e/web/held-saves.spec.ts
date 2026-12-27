/**
 * Pages saved in passing are private for a moment before anyone else, Curius
 * included, gets them. And who gets a page when nobody chose.
 */

import type { TestUser } from "../fixtures/backend";

import { api } from "../../convex/_generated/api";
import { connectCurius, curius } from "../fixtures/curius";
import { befriend, userId } from "../fixtures/data";
import { expect, test } from "../fixtures/web";

const at = (title: string) => `https://example.com/${title}`;
const GRACE_MS = 4000;

/** The titles of `owner`'s saved pages that `viewer` may see. */
async function seen(viewer: TestUser, owner: TestUser): Promise<string[]> {
	const { page } = await viewer.client.query(api.users.getUserBookmarks, {
		userId: await userId(owner),
		paginationOpts: { numItems: 50, cursor: null },
	});
	return page.map(({ title }) => title ?? "").toSorted();
}

const hold = (user: TestUser, title: string) =>
	user.client.mutation(api.bookmarks.create, {
		url: at(title),
		title,
		visibility: "friends",
		hold: true,
		toCurius: true,
	});

const connect = (user: TestUser) =>
	connectCurius(user, {
		savingToCurius: true,
		sendNewSaves: true,
		timings: { graceMs: GRACE_MS },
	});

const sent = async (user: TestUser) =>
	(await curius(user)).writes.map(({ input }) => input.url);

test("a new account's saved pages are for friends", async ({ newUser }) => {
	const [ada, ben, eve] = await Promise.all([
		newUser("Ada"),
		newUser("Ben"),
		newUser("Eve"),
	]);
	await befriend(ada, ben);
	await ada.client.mutation(api.bookmarks.create, {
		url: at("default"),
		title: "By default",
	});
	await ada.client.mutation(api.bookmarks.create, {
		url: at("public"),
		title: "For anyone",
		visibility: "public",
	});
	expect(await seen(ben, ada)).toEqual(["By default", "For anyone"]);
	expect(await seen(eve, ada)).toEqual(["For anyone"]);
});

test("a held page is shared, and sent, only once its hold ends", async ({
	newUser,
}) => {
	const [ada, ben] = await Promise.all([newUser("Ada"), newUser("Ben")]);
	await befriend(ada, ben);
	await connect(ada);
	const saved = await hold(ada, "held");
	expect(saved).toMatchObject({
		visibility: "private",
		held: { visibility: "friends" },
	});
	expect(await seen(ada, ada)).toEqual(["held"]);
	expect(await seen(ben, ada)).toEqual([]);
	expect(await sent(ada)).toEqual([]);

	await expect.poll(() => seen(ben, ada)).toEqual(["held"]);
	expect(Date.now()).toBeGreaterThanOrEqual(saved!.held!.until);
	await expect.poll(() => sent(ada)).toEqual([at("held")]);
});

test("a page made private or deleted during its hold never gets out", async ({
	newUser,
}) => {
	const [ada, ben] = await Promise.all([newUser("Ada"), newUser("Ben")]);
	await befriend(ada, ben);
	await connect(ada);
	const [kept, deleted] = [
		await hold(ada, "made private"),
		await hold(ada, "deleted"),
	];
	await ada.client.mutation(api.bookmarks.update, {
		id: kept!._id,
		visibility: "private",
	});
	await ada.client.mutation(api.bookmarks.remove, { id: deleted!._id });

	// Held later for just as long, so the others' time is up when it appears.
	await hold(ada, "control");
	await expect.poll(() => seen(ben, ada)).toEqual(["control"]);
	await expect.poll(() => sent(ada)).toEqual([at("control")]);
	expect(await seen(ada, ada)).toEqual(["control", "made private"]);
});
