import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Doc, Id } from "./_generated/dataModel";

import { api, internal } from "./_generated/api";
import {
	befriend,
	connectCurius,
	firstPage,
	setup,
	signUp,
	signUpWithCurius,
	stubCuriusEnv,
	type T,
	type User,
} from "./testkit.helpers";

const url = "https://example.com/zebra";
const clientId = "0b6f1c1e-3d0f-4a55-9d4e-0c5a4b3f2a10";
type Visibility = Doc<"highlights">["visibility"];

const save = (
	user: User,
	extra: { visibility?: Visibility; toCurius?: boolean; clientId?: string } = {}
) =>
	user.as.mutation(api.bookmarks.create, {
		url,
		title: "Zebra page",
		tags: ["stripes"],
		hold: true,
		...extra,
	});
const read = (t: T, id: Id<"bookmarks">) => t.run((ctx) => ctx.db.get(id));

/** Everything another person can ask that could tell of a saved page. */
async function seenBy(
	viewer: Pick<User["as"], "query">,
	owner: User,
	urlHash: string
) {
	const userId = owner.id;
	const lists = { userId, paginationOpts: firstPage };
	return JSON.stringify([
		await viewer.query(api.users.getUserBookmarks, lists),
		await viewer.query(api.users.getUserBookmarks, {
			...lists,
			search: "zebra",
		}),
		await viewer.query(api.users.getUserTags, { userId }),
		await viewer.query(api.users.getByUsername, { username: "ada" }),
		await viewer.query(api.feed.home, {}),
		await viewer.query(api.feed.feedBookmarks, { paginationOpts: firstPage }),
		await viewer.query(api.friendships.listFriends, {}),
		await viewer.query(api.search.search, { q: "zebra stripes" }),
		await viewer.query(api.bookmarks.getByUrl, {
			urlHashPrefix: urlHash.slice(0, 4),
		}),
		await viewer.query(api.bookmarks.listReadLater, {}),
		await viewer.query(api.library.pages, {
			paginationOpts: firstPage,
			withFriends: true,
		}),
	]);
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("a page saved in passing", () => {
	const finish = (t: T) => t.finishAllScheduledFunctions(vi.runAllTimers);

	it("is there for its owner at once, and for nobody else for 30 seconds", async () => {
		const t = setup();
		const [ada, bob] = [await signUp(t, "ada"), await signUp(t, "bob")];
		await befriend(t, ada.id, bob.id);
		// Bob has the same page to read, which lists friends who saved it.
		await bob.as.mutation(api.bookmarks.create, {
			url,
			title: "Mine",
			tags: ["to-read"],
		});
		const views = async () => [
			await seenBy(bob.as, ada, urlHash),
			await seenBy(t, ada, urlHash),
		];
		const { _id, urlHash } = await bob.as
			.query(api.bookmarks.list, { paginationOpts: firstPage })
			.then(({ page }) => ({
				_id: page[0]?._id,
				urlHash: page[0]?.urlHash ?? "",
			}));
		expect(_id).toBeDefined();
		const before = await views();

		const saved = await save(ada, { visibility: "public" });
		expect(saved).toMatchObject({
			visibility: "private",
			held: { visibility: "public" },
		});
		const heldFor = (saved.held?.until ?? 0) - Date.now();
		expect(Math.abs(heldFor - 30_000)).toBeLessThan(100);
		const found = await ada.as.query(api.bookmarks.getByUrl, {
			urlHashPrefix: urlHash.slice(0, 4),
		});
		expect(found.items[0]?.held).toEqual(saved.held);
		expect(await views()).toEqual(before);

		vi.advanceTimersByTime(29_000);
		await t.finishInProgressScheduledFunctions();
		expect(await views()).toEqual(before);

		await finish(t);
		expect(await read(t, saved._id)).toMatchObject({ visibility: "public" });
		expect((await read(t, saved._id))?.held).toBeUndefined();
		for (const view of await views()) expect(view).toContain("Zebra page");
		const counts = await ada.as.query(api.bookmarks.audienceCounts, {});
		expect(counts).toMatchObject({
			private: { pages: 0 },
			public: { pages: 1 },
		});
	});

	it("gets the audience chosen last, at the same moment", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		const { _id: id, held } = await save(ada, { visibility: "public" });
		vi.advanceTimersByTime(10_000);
		await ada.as.mutation(api.bookmarks.update, { id, title: "New title" });
		const changed = await ada.as.mutation(api.bookmarks.update, {
			id,
			visibility: "friends",
		});
		expect(changed).toMatchObject({
			visibility: "private",
			held: { visibility: "friends", until: held?.until },
		});
		await finish(t);
		expect(await read(t, id)).toMatchObject({
			visibility: "friends",
			title: "New title",
		});
	});

	it("stays private if that was chosen, and is gone if deleted", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		const first = await save(ada, { visibility: "public" });
		const mine = await ada.as.mutation(api.bookmarks.update, {
			id: first._id,
			visibility: "private",
		});
		expect(mine.held).toBeUndefined();
		await finish(t);
		expect(await read(t, first._id)).toMatchObject({ visibility: "private" });

		await ada.as.mutation(api.bookmarks.remove, { id: first._id });
		const second = await save(ada, { visibility: "public" });
		await ada.as.mutation(api.bookmarks.remove, { id: second._id });
		await finish(t);
		expect(await t.run((ctx) => ctx.db.query("bookmarks").collect())).toEqual(
			[]
		);
		const counts = await ada.as.query(api.bookmarks.audienceCounts, {});
		expect(counts).toMatchObject({
			private: { pages: 0 },
			public: { pages: 0 },
		});
	});

	it("isn't held again by a retry", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		const first = await save(ada, { visibility: "public", clientId });
		vi.advanceTimersByTime(10_000);
		const during = await save(ada, { visibility: "public", clientId });
		expect([during._id, during.held]).toEqual([first._id, first.held]);
		await finish(t);
		const after = await save(ada, { visibility: "public", clientId });
		expect(after).toMatchObject({ _id: first._id, visibility: "public" });
		expect(after.held).toBeUndefined();
	});

	it("follows a change of all pages with its audience", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		const { _id: id } = await save(ada, { visibility: "public" });
		// It isn't one of the "Only me" pages, though it is private for now.
		await ada.as.mutation(api.bookmarks.changeAudience, {
			from: ["private"],
			to: "friends",
		});
		expect((await read(t, id))?.held?.visibility).toBe("public");
		await vi.advanceTimersByTimeAsync(10);
		await t.finishInProgressScheduledFunctions();
		await t.run((ctx) => ctx.db.patch(ada.id, { audienceChange: undefined }));
		await ada.as.mutation(api.bookmarks.changeAudience, {
			from: ["public"],
			to: "private",
		});
		await finish(t);
		const row = await read(t, id);
		expect([row?.visibility, row?.held]).toEqual(["private", undefined]);
	});

	it("stays private if its time never comes, until the owner chooses again", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		const { _id: id } = await save(ada, { visibility: "public" });
		vi.setSystemTime(Date.now() + 60_000);
		await ada.as.mutation(api.bookmarks.update, { id, title: "x" });
		expect((await read(t, id))?.visibility).toBe("private");
		await ada.as.mutation(api.bookmarks.update, { id, visibility: "friends" });
		const row = await read(t, id);
		expect([row?.visibility, row?.held]).toEqual(["friends", undefined]);
	});

	it("isn't held when it is only for its owner, or saved on purpose", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		const quiet = await save(ada, { visibility: "private" });
		expect(quiet.held).toBeUndefined();
		const open = await ada.as.mutation(api.bookmarks.create, {
			url: "https://example.com/other",
			visibility: "public",
		});
		expect(open).toMatchObject({ visibility: "public" });
		expect(open.held).toBeUndefined();
	});
});

describe("a held page for Curius", () => {
	beforeEach(() => {
		vi.useRealTimers();
		stubCuriusEnv();
	});
	afterEach(() => vi.unstubAllEnvs());

	async function start() {
		const t = setup();
		const ada = await signUpWithCurius(t, "ada", {
			savingToCurius: true,
			timings: { graceMs: 600_000 },
		});
		await connectCurius(ada, { sendNewSaves: true });
		const jobs = () => t.run((ctx) => ctx.db.query("curiusOutbox").collect());
		const saved = await save(ada, { visibility: "public", toCurius: true });
		expect(saved).toMatchObject({
			toCurius: true,
			curius: { state: "waiting" },
		});
		expect(await jobs()).toEqual([]);
		const end = async () => {
			// As if nothing else were running at that moment.
			await t.mutation(internal.bookmarks.releaseHold, {
				id: saved._id,
				until: saved.held?.until ?? 0,
			});
			return jobs();
		};
		return { t, ada, id: saved._id, jobs, end };
	}

	it("leaves for there the moment friends can see it", async () => {
		const { end, id, t } = await start();
		const [job, ...others] = await end();
		expect(others).toEqual([]);
		expect(job).toMatchObject({ kind: "saveBookmark", bookmarkId: id });
		expect(job?.nextAttemptAt).toBeLessThanOrEqual(Date.now());
		expect(await read(t, id)).toMatchObject({
			visibility: "public",
			toCurius: true,
		});
	});

	it("never does once that is called off, one way or another", async () => {
		const ways: ((user: User, id: Id<"bookmarks">) => Promise<unknown>)[] = [
			(ada, id) =>
				ada.as.mutation(api.bookmarks.update, { id, toCurius: false }),
			(ada, id) =>
				ada.as.mutation(api.bookmarks.update, { id, visibility: "private" }),
			(ada, id) => ada.as.mutation(api.bookmarks.remove, { id }),
			(ada, bookmarkId) =>
				ada.as.mutation(api.curius.removeCopy, { bookmarkId }),
			(ada) => ada.as.mutation(api.curius.setSendNewSaves, { on: false }),
			// Read later, also when it is taken off the list again.
			async (ada, id) => {
				await ada.as.mutation(api.bookmarks.toggleReadLater, { id });
				await ada.as.mutation(api.bookmarks.toggleReadLater, { id });
			},
		];
		for (const callOff of ways) {
			const { ada, id, end } = await start();
			await callOff(ada, id);
			expect(await end()).toEqual([]);
		}
	});
});

describe("someone who never chose who sees their pages", () => {
	it("shares new ones with friends, while older ones keep their audience", async () => {
		const t = setup();
		const [ada, eve] = [await signUp(t, "ada"), await signUp(t, "eve")];
		await t.run((ctx) =>
			ctx.db.insert("bookmarks", {
				userId: ada.id,
				url: "https://example.com/old",
				urlHash: "old",
				savedAt: 1,
			})
		);
		const settings = await ada.as.query(api.users.getSettings, {});
		expect(settings?.bookmarksVisibility).toBe("friends");
		const added = await ada.as.mutation(api.bookmarks.create, { url });
		expect(added.visibility).toBe("friends");
		const seen = async () =>
			(
				await eve.as.query(api.users.getUserBookmarks, {
					userId: ada.id,
					paginationOpts: firstPage,
				})
			).page.map((b) => b.url);
		expect(await seen()).toEqual(["https://example.com/old"]);
		// Also once they do choose.
		await ada.as.mutation(api.users.updateSettings, {
			bookmarksVisibility: "friends",
		});
		expect(await seen()).toEqual(["https://example.com/old"]);
	});

	it("keeps a stored setting", async () => {
		const t = setup();
		const ada = await signUp(t, "ada", { bookmarksVisibility: "public" });
		const added = await ada.as.mutation(api.bookmarks.create, { url });
		expect(added.visibility).toBe("public");
	});
});
