import { describe, expect, it } from "vitest";

import { api } from "./_generated/api";
import {
	befriend,
	firstPage,
	highlight,
	setup,
	signUp,
	type T,
	type User,
} from "./testkit.helpers";

const friendships = (t: T) =>
	t.run((ctx) => ctx.db.query("friendships").collect());
const request = (from: User, to: User) =>
	from.as.mutation(api.friendships.sendRequest, { addresseeId: to.id });

describe("friend requests", () => {
	it("moves both people through outgoing, incoming and friends", async () => {
		const t = setup();
		const [ada, bob] = [await signUp(t, "ada"), await signUp(t, "bob")];
		const relation = async (viewer: User, username: string) =>
			(await viewer.as.query(api.users.getByUsername, { username }))
				?.relationship;
		expect(await relation(ada, "ada")).toBe("self");
		expect(await relation(ada, "bob")).toBe("none");
		const id = await request(ada, bob);
		expect(await relation(ada, "bob")).toBe("outgoing");
		expect(await relation(bob, "ada")).toBe("incoming");
		await bob.as.mutation(api.friendships.accept, { id });
		expect(await relation(ada, "bob")).toBe("friends");
	});

	it("only lets the addressee answer and the requester cancel", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		const bob = await signUp(t, "bob");
		const eve = await signUp(t, "eve");
		const id = await request(ada, bob);
		for (const user of [ada, eve]) {
			await expect(
				user.as.mutation(api.friendships.accept, { id })
			).rejects.toThrow(/not found/);
		}
		for (const user of [bob, eve]) {
			await expect(
				user.as.mutation(api.friendships.cancelRequest, { id })
			).rejects.toThrow(/not found/);
		}
		await ada.as.mutation(api.friendships.cancelRequest, { id });
		expect(await friendships(t)).toEqual([]);
	});

	it("hides a decline from the requester and holds off a repeat", async () => {
		const t = setup();
		const [ada, bob] = [await signUp(t, "ada"), await signUp(t, "bob")];
		const id = await request(ada, bob);
		await bob.as.mutation(api.friendships.reject, { id });
		const seen = await ada.as.query(api.users.getByUsername, {
			username: "bob",
		});
		expect(seen?.relationship).toBe("none");
		await expect(request(ada, bob)).rejects.toThrow(/right now/);
		// Neither cancelling nor unfriending is a way around the wait.
		await expect(
			ada.as.mutation(api.friendships.cancelRequest, { id })
		).rejects.toThrow(/not found/);
		await expect(
			ada.as.mutation(api.friendships.removeFriend, { targetUserId: bob.id })
		).rejects.toThrow(/not found/);
		// The person who declined can still change their mind.
		await request(bob, ada);
		expect(await friendships(t)).toMatchObject([
			{ requesterId: bob.id, status: "pending" },
		]);
	});

	it("allows another request once the wait is over", async () => {
		const t = setup();
		const [ada, bob] = [await signUp(t, "ada"), await signUp(t, "bob")];
		await t.run((ctx) =>
			ctx.db.insert("friendships", {
				requesterId: ada.id,
				addresseeId: bob.id,
				status: "rejected",
				updatedAt: Date.now() - 31 * 24 * 60 * 60 * 1000,
			})
		);
		await request(ada, bob);
		expect(await friendships(t)).toMatchObject([{ status: "pending" }]);
	});

	it("settles duplicate rows when accepting and when unfriending", async () => {
		const t = setup();
		const [ada, bob] = [await signUp(t, "ada"), await signUp(t, "bob")];
		const id = await t.run(async (ctx) => {
			const status = "pending" as const;
			await ctx.db.insert("friendships", {
				requesterId: ada.id,
				addresseeId: bob.id,
				status,
			});
			return ctx.db.insert("friendships", {
				requesterId: bob.id,
				addresseeId: ada.id,
				status,
			});
		});
		await ada.as.mutation(api.friendships.accept, { id });
		expect(await friendships(t)).toMatchObject([{ status: "accepted" }]);
		await befriend(t, ada.id, bob.id);
		await bob.as.mutation(api.friendships.removeFriend, {
			targetUserId: ada.id,
		});
		expect(await friendships(t)).toEqual([]);
	});
});

describe("people search", () => {
	const search = (user: User, q: string) =>
		user.as.query(api.users.searchPeople, { q });

	it("finds by username prefix and exact email, never returning emails", async () => {
		const t = setup();
		const [ada, bob] = [await signUp(t, "ada"), await signUp(t, "bobby")];
		for (const q of ["bob", "@BOB", "bobby@example.com"]) {
			const found = await search(ada, q);
			expect(found).toMatchObject([{ _id: bob.id, relationship: "none" }]);
			expect(JSON.stringify(found)).not.toContain("example.com");
		}
		expect(await search(ada, "bobby@exam")).toEqual([]);
		expect(await t.query(api.users.searchPeople, { q: "bob" })).toEqual([]);
	});

	it("leaves out private, banned and unverified matches, and oneself", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		const hidden = await signUp(t, "zoe_hidden", {
			profileVisibility: "private",
		});
		await signUp(t, "zoe_banned", { banned: true });
		await signUp(t, "other", {
			email: "unverified@example.com",
			emailVerified: false,
		});
		for (const q of ["zoe", "unverified@example.com", "ada"]) {
			expect(await search(ada, q)).toEqual([]);
		}
		// Someone who already reached out can be found.
		await request(hidden, ada);
		expect(await search(ada, "zoe")).toMatchObject([
			{ relationship: "incoming" },
		]);
	});
});

describe("feed", () => {
	it("mixes friends' items and never shows private or strangers' ones", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		const bob = await signUp(t, "bob");
		const eve = await signUp(t, "eve");
		await befriend(t, ada.id, bob.id);
		await highlight(bob, "for me", "private");
		await highlight(bob, "for friends", "friends");
		await bob.as.mutation(api.bookmarks.create, {
			url: "https://example.com/a",
			title: "Page A",
		});
		await highlight(eve, "from a stranger", "public");

		const home = await ada.as.query(api.feed.home, {});
		expect(home.hasFriends).toBe(true);
		expect(home.items.map((i) => i.kind).toSorted()).toEqual([
			"bookmark",
			"highlight",
		]);
		expect(home.items.every((i) => i.title === "Page A")).toBe(true);
		expect(JSON.stringify(home)).not.toMatch(/for me|stranger/);
		expect((await eve.as.query(api.feed.home, {})).hasFriends).toBe(false);
	});

	it.each([
		{ bookmarksVisibility: "private" as const },
		{ profileVisibility: "private" as const },
	])("leaves out bookmarks hidden by %o", async (setting) => {
		const t = setup();
		const ada = await signUp(t, "ada");
		const bob = await signUp(t, "bob", setting);
		await befriend(t, ada.id, bob.id);
		await bob.as.mutation(api.bookmarks.create, { url: "https://a.com" });
		expect((await ada.as.query(api.feed.home, {})).items).toEqual([]);
		const listed = await ada.as.query(api.feed.feedBookmarks, {
			paginationOpts: firstPage,
		});
		expect(listed.page).toEqual([]);
	});

	it("pages through everything once, even when timestamps tie", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		for (const friend of [await signUp(t, "bob"), await signUp(t, "cat")]) {
			await befriend(t, ada.id, friend.id);
			await t.run(async (ctx) => {
				for (let i = 0; i < 7; i++) {
					await ctx.db.insert("bookmarks", {
						userId: friend.id,
						url: `https://example.com/${friend.id}/${i}`,
						urlHash: `${friend.id}${i}`,
						// Most share one moment, as an import would leave them.
						savedAt: i < 5 ? 1000 : 2000 + i,
					});
				}
			});
		}
		const seen: string[] = [];
		let cursor: string | undefined;
		do {
			const page = await ada.as.query(api.feed.home, { limit: 3, cursor });
			seen.push(...page.items.map((i) => i._id));
			cursor = page.nextCursor ?? undefined;
		} while (cursor && seen.length < 50);
		expect(seen).toHaveLength(14);
		expect(new Set(seen).size).toBe(14);
	});
});

describe("search", () => {
	const contents = async (user: User) =>
		(await user.as.query(api.search.search, { q: "quokka" })).results;

	it("returns what the caller may see, with authors, and nothing else", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		const bob = await signUp(t, "bob");
		const eve = await signUp(t, "eve");
		await befriend(t, ada.id, bob.id);
		await highlight(bob, "quokka shared", "friends");
		await highlight(bob, "quokka secret", "private");
		await highlight(eve, "quokka open", "public");
		await highlight(eve, "quokka circle", "friends");
		const results = await contents(ada);
		expect(results.map((r) => r.content).toSorted()).toEqual([
			"quokka open",
			"quokka shared",
		]);
		expect(results.every((r) => r.user?.name)).toBe(true);
	});

	it("isn't crowded out by other people's private items", async () => {
		const t = setup();
		const [ada, eve] = [await signUp(t, "ada"), await signUp(t, "eve")];
		const { selector } = await highlight(eve, "quokka", "private");
		await t.run(async (ctx) => {
			for (let i = 0; i < 120; i++) {
				await ctx.db.insert("highlights", {
					userId: eve.id,
					url: "https://example.com/e",
					urlHash: "e",
					selector,
					text: "quokka",
					visibility: "private",
					searchContent: "quokka",
				});
			}
		});
		await highlight(ada, "my quokka", "private");
		expect((await contents(ada)).map((r) => r.content)).toEqual(["my quokka"]);
	});

	it("leaves out comments on highlights the caller can't see", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		const bob = await signUp(t, "bob");
		const cat = await signUp(t, "cat");
		await befriend(t, ada.id, bob.id);
		await befriend(t, bob.id, cat.id);
		const shared = await highlight(bob, "a passage", "friends");
		const hidden = await highlight(cat, "cat's passage", "friends");
		for (const [h, content] of [
			[shared, "quokka remark"],
			[hidden, "quokka aside"],
		] as const) {
			await bob.as.mutation(api.comments.create, {
				highlightId: h._id,
				content,
			});
		}
		expect(await contents(ada)).toMatchObject([
			{ content: "quokka remark", highlightText: "a passage" },
		]);
	});
});
