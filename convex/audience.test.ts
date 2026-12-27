import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Doc, Id } from "./_generated/dataModel";

import { api, internal } from "./_generated/api";
import { recount } from "./lib/stats";
import { hashPage } from "./lib/url";
import {
	befriend,
	firstPage,
	highlight,
	setup,
	signUp,
	type T,
	type User,
} from "./testkit.helpers";

type Visibility = "private" | "friends" | "public";

const bookmark = (user: User, name: string, visibility?: Visibility) =>
	user.as.mutation(api.bookmarks.create, {
		url: `https://example.com/${name}`,
		title: name,
		tags: [`tag-${name}`, "shared"],
		visibility,
	});

/** Every way someone can come across another person's bookmarks. */
async function namesSeen(client: Pick<User["as"], "query">, owner: User) {
	const args = { userId: owner.id, paginationOpts: firstPage };
	const titles = (page: { title?: string }[]) =>
		page.map((b) => b.title).toSorted();
	const listed = await client.query(api.users.getUserBookmarks, args);
	const found = await client.query(api.users.getUserBookmarks, {
		...args,
		search: "example.com",
	});
	const tags = await client.query(api.users.getUserTags, { userId: owner.id });
	const shared = tags.find((tag) => tag.name === "shared");
	const tagged = shared
		? await client.query(api.users.getUserBookmarks, {
				...args,
				tagId: shared._id,
			})
		: { page: [] };
	const profile = await client.query(api.users.getByUsername, {
		username: "ada",
	});
	const names = titles(listed.page);
	expect(titles(found.page)).toEqual(names);
	expect(titles(tagged.page)).toEqual(names);
	expect(shared?.bookmarkCount ?? 0).toBe(names.length);
	expect(tags.filter((tag) => tag !== shared).map((tag) => tag.name)).toEqual(
		expect.arrayContaining(names.map((name) => `tag-${name}`))
	);
	expect(tags).toHaveLength(names.length + (shared ? 1 : 0));
	expect(profile?.bookmarkCount ?? 0).toBe(names.length);
	return names;
}

/** Turn bookmarks back into ones from before they had audiences. */
async function makeOld(t: T, user: User, ...ids: Id<"bookmarks">[]) {
	await t.run(async (ctx) => {
		for (const id of ids) await ctx.db.patch(id, { visibility: undefined });
		await recount(ctx, user.id);
	});
}

/** Ada has one old bookmark and one of each audience. */
async function people(t: T, setting?: Visibility) {
	const ada = await signUp(t, "ada", { bookmarksVisibility: setting });
	await t.run((ctx) =>
		ctx.db.insert("userStats", {
			userId: ada.id,
			private: 0,
			friends: 0,
			public: 0,
			bookmarks: 0,
		})
	);
	const bob = await signUp(t, "bob");
	const eve = await signUp(t, "eve");
	await befriend(t, ada.id, bob.id);
	const { _id } = await bookmark(ada, "following");
	await makeOld(t, ada, _id);
	await bookmark(ada, "hidden", "private");
	await bookmark(ada, "circle", "friends");
	await bookmark(ada, "open", "public");
	return { ada, bob, eve };
}

describe("a bookmark's own audience", () => {
	it.each([
		["public", ["circle", "following", "open"], ["following", "open"]],
		["friends", ["circle", "following", "open"], ["open"]],
		["private", ["circle", "open"], ["open"]],
	] as const)(
		"with the setting at %s, is what others see everywhere",
		async (setting, friendSees, strangerSees) => {
			const t = setup();
			const { ada, bob, eve } = await people(t, setting);
			expect(await namesSeen(bob.as, ada)).toEqual(friendSees);
			for (const stranger of [eve.as, t]) {
				expect(await namesSeen(stranger, ada)).toEqual(strangerSees);
			}

			const home = await bob.as.query(api.feed.home, {});
			expect(home.items.map((i) => i.title).toSorted()).toEqual(friendSees);
			const feed = await bob.as.query(api.feed.feedBookmarks, {
				paginationOpts: firstPage,
			});
			expect(feed.page.map((b) => b.title).toSorted()).toEqual(friendSees);
			for (const { as } of [bob, eve]) {
				const { results } = await as.query(api.search.search, { q: "hidden" });
				expect(results).toEqual([]);
			}
			// Nor is anyone told which ones have an audience of their own.
			expect(JSON.stringify(feed.page)).not.toContain('"visibility"');

			const mine = await ada.as.query(api.bookmarks.list, {
				paginationOpts: firstPage,
			});
			expect(mine.page).toHaveLength(4);
			expect((await ada.as.query(api.users.getMe, {}))?.bookmarkCount).toBe(4);
		}
	);

	it("is hidden along with a private profile", async () => {
		const t = setup();
		const { ada, bob } = await people(t);
		await t.run((ctx) =>
			ctx.db.patch(ada.id, { profileVisibility: "private" })
		);
		expect((await bob.as.query(api.feed.home, {})).items).toEqual([]);
		const { page } = await bob.as.query(api.users.getUserBookmarks, {
			userId: ada.id,
			paginationOpts: firstPage,
		});
		expect(page).toEqual([]);
	});

	it("is the default at the time of saving, and stays that way", async () => {
		const t = setup();
		const { ada, eve } = await people(t);
		const set = (bookmarksVisibility: Visibility) =>
			ada.as.mutation(api.users.updateSettings, { bookmarksVisibility });
		await set("private");
		const { _id: id, visibility } = await bookmark(ada, "saved-later");
		expect(visibility).toBe("private");
		// Neither narrowing nor widening touches older pages, whether they
		// have an audience of their own or not.
		expect(await namesSeen(eve.as, ada)).toEqual(["following", "open"]);
		await set("public");
		expect(await namesSeen(eve.as, ada)).toEqual(["following", "open"]);

		// One at a time, and an edit that doesn't mention it leaves it alone.
		const { update } = api.bookmarks;
		await ada.as.mutation(update, { id, visibility: "public" });
		await ada.as.mutation(update, { id, description: "x" });
		expect(await namesSeen(eve.as, ada)).toEqual([
			"following",
			"open",
			"saved-later",
		]);
	});

	it("keeps pages full, whatever is hidden", async () => {
		const t = setup();
		const { ada, eve } = await people(t);
		for (let i = 0; i < 5; i++) await bookmark(ada, `secret${i}`, "private");
		const seen: (string | undefined)[] = [];
		let cursor: string | null = null;
		for (let i = 0; i < 2; i++) {
			const result: {
				page: { title?: string }[];
				isDone: boolean;
				continueCursor: string;
			} = await eve.as.query(api.users.getUserBookmarks, {
				userId: ada.id,
				paginationOpts: { numItems: 1, cursor },
			});
			seen.push(...result.page.map((b) => b.title));
			cursor = result.continueCursor;
		}
		expect(seen).toEqual(["open", "following"]);
	});

	it("is told to its owner, in the app, the CLI and the export", async () => {
		const t = setup();
		const { ada } = await people(t);
		const cli = await t.query(internal.bookmarks.listByUserInternal, {
			userId: ada.id,
			paginationOpts: firstPage,
		});
		const { bookmarks } = JSON.parse(
			await ada.as.action(api.users.exportData, {})
		) as { bookmarks: { title: string; visibility?: string }[] };
		for (const list of [cli.page, bookmarks]) {
			const byName = Object.fromEntries(
				list.map((b) => [b.title, b.visibility ?? null])
			);
			expect(byName).toEqual({
				following: "public",
				hidden: "private",
				circle: "friends",
				open: "public",
			});
		}
	});
});

describe("a page's note", () => {
	it("is returned to its owner and never to anyone else", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		const bob = await signUp(t, "bob", { highlightDisplayFilter: "anyone" });
		const eve = await signUp(t, "eve", { highlightDisplayFilter: "anyone" });
		await befriend(t, ada.id, bob.id);
		const { _id, urlHash, url } = await bookmark(ada, "page", "public");
		await t.run((ctx) => ctx.db.patch(_id, { note: "secret words" }));
		await highlight(ada, "page quote", "public", url);

		const keyOf = async (user: User) => {
			const key = `gloss_sk_${user.id}`;
			const bytes = await crypto.subtle.digest(
				"SHA-256",
				new TextEncoder().encode(key)
			);
			const keyHash = Array.from(new Uint8Array(bytes), (b) =>
				b.toString(16).padStart(2, "0")
			).join("");
			await t.run((ctx) =>
				ctx.db.insert("apiKeys", {
					userId: user.id,
					keyHash,
					keyPrefix: "gloss_sk",
					name: "test",
					scope: "read",
					revoked: false,
				})
			);
			return key;
		};
		const callCli = async (user: User) => {
			const headers = { Authorization: `Bearer ${await keyOf(user)}` };
			const paths = [
				"/api/search?q=page",
				"/api/search?q=secret",
				"/api/bookmarks",
				"/api/bookmarks/tags",
				"/api/highlights/mine",
			];
			return Promise.all(
				paths.map(async (path) => {
					const response = await t.fetch(path, { headers });
					expect(response.status).toBe(200);
					return response.text();
				})
			);
		};
		const paginationOpts = firstPage;
		const lists = { userId: ada.id, paginationOpts };
		const bucket = { urlHashPrefix: urlHash.slice(0, 4) };
		const everything = async ({ query }: Pick<User["as"], "query">) => [
			await query(api.users.getUserBookmarks, lists),
			await query(api.users.getUserBookmarks, { ...lists, search: "page" }),
			await query(api.users.getUserHighlights, lists),
			await query(api.users.getUserTags, { userId: ada.id }),
			await query(api.users.getByUsername, { username: "ada" }),
			await query(api.feed.home, {}),
			await query(api.feed.feedBookmarks, { paginationOpts }),
			await query(api.feed.feedHighlights, { paginationOpts }),
			await query(api.search.search, { q: "page" }),
			await query(api.search.search, { q: "secret" }),
			await query(api.highlights.getByUrl, bucket),
			await query(api.highlights.getByUrl, { url }),
			await query(api.bookmarks.getByUrl, bucket),
			await query(api.bookmarks.checkUrl, { url }),
			await query(api.bookmarks.list, { paginationOpts }),
		];
		for (const viewer of [bob.as, eve.as, t]) {
			const seen = JSON.stringify(await everything(viewer));
			expect(seen).toContain("page");
			expect(seen).not.toContain("secret");
		}
		for (const user of [bob, eve]) {
			expect((await callCli(user)).join()).not.toContain("secret words");
		}
		expect(JSON.stringify(await everything(ada.as))).toContain("secret words");
	});
});

describe("a highlight's page title", () => {
	const url = "https://example.com/page";
	const titlesFor = async (
		client: Pick<User["as"], "query">,
		owner: User,
		q: string
	) => {
		const { page } = await client.query(api.users.getUserHighlights, {
			userId: owner.id,
			paginationOpts: firstPage,
		});
		const { results } = await client.query(api.search.search, { q });
		return [page[0]?.title, results[0]?.title];
	};

	it("is kept from when it was made, cut if long", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		const title = `  ${"t".repeat(5000)}`;
		const saved = await highlight(ada, "quokka", "public", url, { title });
		expect(saved.title).toHaveLength(1000);
		const blank = await highlight(ada, "x", "public", url, { title: " " });
		expect(blank.title).toBeUndefined();
	});

	it("comes from the author's bookmark only if the viewer can see that", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		const bob = await signUp(t, "bob");
		const eve = await signUp(t, "eve");
		await befriend(t, ada.id, bob.id);
		await highlight(ada, "quokka", "public", url);
		const { _id: id } = await ada.as.mutation(api.bookmarks.create, {
			url,
			title: "Ada's words",
			visibility: "friends",
		});
		const known = ["Ada's words", "Ada's words"];
		const unknown = [undefined, undefined];
		expect(await titlesFor(ada.as, ada, "quokka")).toEqual(known);
		expect(await titlesFor(bob.as, ada, "quokka")).toEqual(known);
		expect(await titlesFor(eve.as, ada, "quokka")).toEqual(unknown);
		const home = async () =>
			(await bob.as.query(api.feed.home, {})).items.find(
				(i) => i.kind === "highlight"
			)?.title;
		expect(await home()).toBe("Ada's words");

		await ada.as.mutation(api.bookmarks.update, { id, visibility: "private" });
		expect(await titlesFor(bob.as, ada, "quokka")).toEqual(unknown);
		expect(await home()).toBeUndefined();
	});
});

describe("changing pages already saved", () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	const finish = (t: T) => t.finishAllScheduledFunctions(vi.runAllTimers);
	const counts = async (user: User) => {
		const result = await user.as.query(api.bookmarks.audienceCounts, {});
		if (!result) throw new Error("Signed out");
		return result;
	};
	const change = (user: User, from: Visibility[], to: Visibility) =>
		user.as.mutation(api.bookmarks.changeAudience, { from, to });
	const none = { pages: 0, onCurius: 0 };

	/** Copy a bookmark, so that there are `total` of them. */
	const multiply = (t: T, id: Id<"bookmarks">, total: number) =>
		t.run(async (ctx) => {
			const row = await ctx.db.get(id);
			if (!row) throw new Error("Missing bookmark");
			const { _id, _creationTime, savedAt = 0, ...fields } = row;
			const ids = [id];
			for (let i = 1; i < total; i++) {
				const copy = { ...fields, title: `p${i}`, savedAt: savedAt - i };
				ids.push(await ctx.db.insert("bookmarks", copy));
			}
			await recount(ctx, row.userId);
			return ids;
		});

	it("counts them first, then widens only the groups named", async () => {
		const t = setup();
		const { ada, eve } = await people(t, "friends");
		expect(await counts(ada)).toEqual({
			private: { pages: 1, onCurius: 0 },
			friends: { pages: 2, onCurius: 0 },
			public: { pages: 1, onCurius: 0 },
			onCuriusIsMinimum: false,
			mayHaveCopies: false,
			changing: false,
		});
		await change(ada, ["friends"], "public");
		await finish(t);
		expect(await counts(ada)).toMatchObject({
			private: { pages: 1 },
			friends: none,
			public: { pages: 3 },
			changing: false,
		});
		expect(await namesSeen(eve.as, ada)).toEqual([
			"circle",
			"following",
			"open",
		]);
		expect(await t.query(api.bookmarks.audienceCounts, {})).toBeNull();
	});

	it("narrows them, and still counts copies left on Curius", async () => {
		const t = setup();
		const { ada, bob } = await people(t);
		await t.run(async (ctx) => {
			for (const b of await ctx.db.query("bookmarks").collect()) {
				if (b.title === "hidden") continue;
				await ctx.db.patch(b._id, { curiusLinkId: `link ${b.title}` });
			}
		});
		expect(await counts(ada)).toMatchObject({
			private: { pages: 1, onCurius: 0 },
			friends: { pages: 1, onCurius: 1 },
			public: { pages: 2, onCurius: 2 },
		});
		await change(ada, ["friends", "public"], "private");
		await finish(t);
		expect(await namesSeen(bob.as, ada)).toEqual([]);
		expect(await counts(ada)).toMatchObject({
			private: { pages: 4, onCurius: 3 },
			friends: none,
			public: none,
		});
	});

	it("says when there may be copies it can't count", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		const may = async () => (await counts(ada)).mayHaveCopies;
		const { _id } = await bookmark(ada, "page");
		const { _id: h } = await highlight(ada, "quote", "private");
		expect(await may()).toBe(false);

		const patch = (id: Id<"bookmarks">, fields: Partial<Doc<"bookmarks">>) =>
			t.run((ctx) => ctx.db.patch(id, fields));
		// As the old import left pages, even once the backfill has run.
		await patch(_id, { audienceSetAt: undefined });
		expect(await may()).toBe(true);
		// The old import never stored a favicon, so this was saved by hand.
		await patch(_id, { favicon: "https://example.com/icon.png" });
		expect(await may()).toBe(false);
		// Imported again since: counted, so no longer unknown.
		await patch(_id, { favicon: undefined, curiusLinkId: "1" });
		expect(await may()).toBe(false);
		// Edited since, but still from Curius.
		await patch(_id, {
			importSource: "curius",
			curiusLinkId: undefined,
			audienceSetAt: Date.now(),
		});
		expect(await may()).toBe(true);
		await patch(_id, { importSource: undefined });
		await t.run((ctx) => ctx.db.patch(h, { importSource: "curius" }));
		expect(await may()).toBe(true);
		await t.run((ctx) => ctx.db.patch(h, { importSource: undefined }));
		expect(await may()).toBe(false);
		// Connected.
		await t.run((ctx) =>
			ctx.db.insert("curiusCredentials", {
				userId: ada.id,
				updatedAt: Date.now(),
			})
		);
		expect(await may()).toBe(true);
	});

	it("works through a large library, sparing what changes meanwhile", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		const bob = await signUp(t, "bob");
		await bookmark(bob, "bob's", "private");
		const { _id } = await bookmark(ada, "p0", "private");
		const ids = await multiply(t, _id, 250);
		vi.advanceTimersByTime(1000);
		await change(ada, ["private"], "public");
		expect((await counts(ada)).changing).toBe(true);
		await expect(change(ada, ["public"], "private")).rejects.toThrow(
			/still being changed/
		);

		vi.advanceTimersByTime(1000);
		// Saved as private just now, and set to private once more.
		await bookmark(ada, "late", "private");
		const last = ids.at(-1);
		if (!last) throw new Error("No bookmarks");
		await ada.as.mutation(api.bookmarks.update, {
			id: last,
			visibility: "private",
		});
		await finish(t);
		expect(await counts(ada)).toMatchObject({
			private: { pages: 2 },
			public: { pages: 249 },
			changing: false,
		});
		const stillPrivate = await t.run(async (ctx) =>
			(await ctx.db.query("bookmarks").collect())
				.filter((b) => b.visibility === "private")
				.map((b) => b.title)
		);
		expect(stillPrivate.toSorted()).toEqual(["bob's", "late", "p249"]);
	});

	it("widens nothing when a setting changes halfway through the backfill", async () => {
		const t = setup();
		const ada = await signUp(t, "ada", { bookmarksVisibility: "private" });
		const eve = await signUp(t, "eve");
		const { _id } = await bookmark(ada, "p0");
		await makeOld(t, ada, ...(await multiply(t, _id, 450)));

		await t.mutation(internal.migrations.backfillBookmarkAudience, {});
		const stamped = () =>
			t.run(async (ctx) => {
				const rows = await ctx.db.query("bookmarks").collect();
				return rows.filter((b) => b.visibility === "private").length;
			});
		expect(await stamped()).toBe(200);
		await ada.as.mutation(api.users.updateSettings, {
			bookmarksVisibility: "public",
		});
		expect(await namesSeen(eve.as, ada)).toEqual([]);
		await finish(t);
		expect(await stamped()).toBe(450);
		expect(await namesSeen(eve.as, ada)).toEqual([]);
		expect(await counts(ada)).toMatchObject({
			private: { pages: 450 },
			public: none,
		});
	});
});

describe("looking a page up", () => {
	const nothing = { items: [], truncated: false };
	/** Put a highlight in a bucket of our choosing. */
	const moveTo = (t: T, id: Id<"highlights">, urlHash: string) =>
		t.run((ctx) => ctx.db.patch(id, { urlHash }));
	const hash = (prefix: string, n = 0) =>
		prefix + n.toString(16).padStart(60, "0");
	const lookUp = async (
		client: Pick<User["as"], "query">,
		urlHashPrefix: string
	) => {
		const result = await client.query(api.highlights.getByUrl, {
			urlHashPrefix,
		});
		if (Array.isArray(result)) throw new Error("Expected a bucket");
		return result;
	};

	it.each([
		["/page", "/page/?utm_source=mail#section"],
		["/page//", "/page//"],
	])("works by prefix, and still by address: %s", async (path, seen) => {
		const t = setup();
		const ada = await signUp(t, "ada");
		const url = `https://example.com${path}`;
		await highlight(ada, "x", "private", url);
		await ada.as.mutation(api.bookmarks.create, { url });
		const page = { url: `https://EXAMPLE.com${seen}` };
		expect(await ada.as.query(api.highlights.getByUrl, page)).toHaveLength(1);
		expect(await ada.as.query(api.bookmarks.checkUrl, page)).not.toBeNull();

		const urlHash = await hashPage(page.url);
		const bucket = { urlHashPrefix: urlHash.slice(0, 4) };
		const found = { items: [{ urlHash }], truncated: false };
		expect(await ada.as.query(api.highlights.getByUrl, bucket)).toMatchObject(
			found
		);
		expect(await ada.as.query(api.bookmarks.getByUrl, bucket)).toMatchObject(
			found
		);
		expect(await t.query(api.highlights.getByUrl, bucket)).toEqual(nothing);
		expect(await t.query(api.bookmarks.getByUrl, bucket)).toEqual(nothing);
	});

	it("refuses anything but four characters, without repeating it", async () => {
		const t = setup();
		const { as } = await signUp(t, "ada");
		const full = await hashPage("https://example.com/page");
		const refused = [full, full.slice(0, 5), "abc", "ABCD", "abcg", ""];
		for (const urlHashPrefix of refused) {
			for (const answer of [
				as.query(api.highlights.getByUrl, { urlHashPrefix }),
				as.query(api.bookmarks.getByUrl, { urlHashPrefix }),
				as.query(api.curius.pageHighlights, { urlHashPrefix }),
			]) {
				const error = await answer.then(() => "no error", String);
				expect(error).toMatch(/exactly 4 lowercase hex/);
				if (urlHashPrefix) expect(error).not.toContain(urlHashPrefix);
			}
		}
		await expect(as.query(api.highlights.getByUrl, {})).rejects.toThrow(
			/exactly 4/
		);
	});

	it.each(["me", "friends", "anyone"] as const)(
		"never hints at what is hidden, showing %s",
		async (highlightDisplayFilter) => {
			const t = setup();
			const ada = await signUp(t, "ada");
			const bob = await signUp(t, "bob", { highlightDisplayFilter });
			const eve = await signUp(t, "eve", { highlightDisplayFilter });
			await befriend(t, ada.id, bob.id);
			let n = 1;
			for (const visibility of ["private", "friends", "public"] as const) {
				const { _id } = await highlight(ada, `ada ${visibility}`, visibility);
				await moveTo(t, _id, hash("abcd", n++));
				await ada.as.mutation(api.comments.create, {
					highlightId: _id,
					content: `on ada ${visibility}`,
				});
			}
			const neighbour = await highlight(ada, "next bucket", "public");
			await moveTo(t, neighbour._id, hash("abce"));

			const circle = ["ada friends", "ada public"];
			const forBob = { me: [], friends: circle, anyone: circle };
			const forEve = { me: [], friends: [], anyone: ["ada public"] };
			for (const [client, expected, hiddenHashes] of [
				[bob.as, forBob, [1]],
				[eve.as, forEve, [1, 2]],
			] as const) {
				const result = await lookUp(client, "abcd");
				const texts = result.items.map((h) => h.text).toSorted();
				expect(texts).toEqual(expected[highlightDisplayFilter]);
				expect(result.truncated).toBe(false);
				expect(Object.keys(result).toSorted()).toEqual(["items", "truncated"]);
				for (const h of result.items) {
					expect(h.comments?.map((c) => c.content)).toEqual([`on ${h.text}`]);
				}
				for (const hidden of hiddenHashes) {
					expect(JSON.stringify(result)).not.toContain(hash("abcd", hidden));
				}
			}
			const signedOut = await lookUp(t, "abcd");
			expect(signedOut.items.map((h) => h.text)).toEqual(["ada public"]);
		}
	);

	it("says when something was left out, but only if it was visible", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		const bob = await signUp(t, "bob");
		await befriend(t, ada.id, bob.id);
		const { _id: id } = await highlight(ada, "first", "friends");
		await moveTo(t, id, hash("abcd"));
		const fill = (visibility: Visibility) =>
			t.run(async (ctx) => {
				const row = await ctx.db.get(id);
				if (!row) throw new Error("Missing highlight");
				const { _id, _creationTime, ...fields } = row;
				for (let i = 0; i < 250; i++) {
					await ctx.db.insert("highlights", { ...fields, visibility });
				}
			});
		await fill("private");
		const hidden = await lookUp(bob.as, "abcd");
		expect([hidden.items.length, hidden.truncated]).toEqual([1, false]);
		await fill("friends");
		const crowded = await lookUp(bob.as, "abcd");
		expect([crowded.items.length, crowded.truncated]).toEqual([200, true]);
	});

	it("brings comments along as they are asked for one by one", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		const quiet = await highlight(ada, "quiet", "public");
		const busy = await highlight(ada, "busy", "public");
		await moveTo(t, quiet._id, hash("abcd"));
		await moveTo(t, busy._id, hash("abcd"));
		const say = (content: string) =>
			ada.as.mutation(api.comments.create, { highlightId: quiet._id, content });
		await say("one");
		const gone = await say("two");
		await ada.as.mutation(api.comments.remove, { id: gone._id });
		await t.run(async (ctx) => {
			for (let i = 0; i < 51; i++) {
				await ctx.db.insert("comments", {
					highlightId: busy._id,
					authorId: ada.id,
					content: `${i}`,
				});
			}
		});
		const { items } = await lookUp(ada.as, "abcd");
		const commentsOn = (text: string) =>
			items.find((h) => h.text === text)?.comments;
		expect(commentsOn("quiet")).toHaveLength(1);
		expect(commentsOn("quiet")).toEqual(
			await ada.as.query(api.comments.getForHighlight, {
				highlightId: quiet._id,
			})
		);
		expect(commentsOn("busy")).toBeNull();
	});
});
