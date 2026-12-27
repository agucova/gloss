import { describe, expect, it } from "vitest";

import type { Id } from "./_generated/dataModel";

import { api } from "./_generated/api";
import {
	befriend,
	highlight,
	setup,
	signUp,
	type User,
} from "./testkit.helpers";

const forYou = (user: User) => user.as.query(api.feed.forYou, {});
const kinds = async (user: User) => (await forYou(user)).map((row) => row.kind);
const say = (
	user: User,
	highlightId: Id<"highlights">,
	content: string,
	mentionedUserIds: Id<"users">[] = []
) =>
	user.as.mutation(api.comments.create, {
		highlightId,
		content,
		mentionedUserIds,
	});

async function threeFriends() {
	const t = setup();
	const [ada, bob, cat] = [
		await signUp(t, "ada"),
		await signUp(t, "bob"),
		await signUp(t, "cat"),
	];
	await befriend(t, ada.id, bob.id);
	await befriend(t, bob.id, cat.id);
	await befriend(t, ada.id, cat.id);
	return { t, ada, bob, cat };
}

describe("new comments for you", () => {
	it("says why each one is there, once, and never shows your own", async () => {
		const { ada, bob, cat } = await threeFriends();
		const { _id } = await highlight(ada, "a passage", "friends");
		await say(bob, _id, "first");
		expect(await kinds(ada)).toEqual(["comment"]);
		expect(await kinds(bob)).toEqual([]);
		await say(cat, _id, "@ada look", [ada.id]);
		expect(await forYou(ada)).toMatchObject([
			{
				kind: "mention",
				content: "@ada look",
				author: { name: "cat" },
				highlightText: "a passage",
			},
			{ kind: "comment", content: "first" },
		]);
		expect(await kinds(bob)).toEqual(["reply"]);
	});

	it("drops a thread once you answer, and what you have seen", async () => {
		const { ada, bob, cat } = await threeFriends();
		const { _id } = await highlight(ada, "a passage", "friends");
		const other = await highlight(ada, "another", "friends");
		const first = await say(bob, _id, "one");
		await say(cat, _id, "two");
		await say(bob, other._id, "three");
		// Someone else's row stays.
		await cat.as.mutation(api.feed.markSeen, { commentId: first._id });
		expect(await kinds(ada)).toHaveLength(3);
		await ada.as.mutation(api.feed.markSeen, { commentId: first._id });
		expect(await kinds(ada)).toHaveLength(2);
		await say(ada, _id, "thanks");
		expect((await forYou(ada)).map((r) => r.content)).toEqual(["three"]);
		await ada.as.mutation(api.feed.markSeen, { highlightId: other._id });
		expect(await forYou(ada)).toEqual([]);
	});

	it("hides what you can't see anymore and what was deleted", async () => {
		const { ada, bob, cat } = await threeFriends();
		const { _id } = await highlight(ada, "a passage", "friends");
		await say(bob, _id, "one");
		const two = await say(cat, _id, "two");
		expect(await kinds(bob)).toEqual(["reply"]);
		await ada.as.mutation(api.friendships.removeFriend, {
			targetUserId: bob.id,
		});
		expect(await forYou(bob)).toEqual([]);
		await cat.as.mutation(api.comments.remove, { id: two._id });
		expect((await forYou(ada)).map((r) => r.content)).toEqual(["one"]);
	});

	it("tells people an edit newly mentions, but nobody twice", async () => {
		const { t, ada, bob, cat } = await threeFriends();
		const { _id } = await highlight(ada, "a passage", "friends");
		const { _id: id } = await say(bob, _id, "hm");
		await ada.as.mutation(api.feed.markSeen, { commentId: id });
		const edit = (mentionedUserIds: Id<"users">[]) =>
			bob.as.mutation(api.comments.update, {
				id,
				content: "hm!",
				mentionedUserIds,
			});
		await edit([cat.id]);
		expect(await kinds(cat)).toEqual(["mention"]);
		await cat.as.mutation(api.feed.markSeen, { commentId: id });
		await edit([cat.id]);
		expect([await forYou(cat), await forYou(ada)]).toEqual([[], []]);
		await ada.as.mutation(api.highlights.remove, { id: _id });
		expect(
			await t.run((ctx) => ctx.db.query("unreadComments").collect())
		).toEqual([]);
	});
});

describe("friends", () => {
	it("come with the newest thing they let friends see", async () => {
		const { ada, bob } = await threeFriends();
		const read = async () =>
			(await ada.as.query(api.friendships.listFriends, {})).find(
				(f) => f.name === "bob"
			)?.lastRead;
		expect(await read()).toBeNull();
		await highlight(bob, "shared", "friends", "https://www.example.com/a");
		await highlight(bob, "hidden", "private", "https://example.com/secret");
		await bob.as.mutation(api.bookmarks.create, {
			url: "https://example.com/also-secret",
			title: "Secret",
			visibility: "private",
		});
		expect(await read()).toMatchObject({
			title: "example.com",
			url: "https://www.example.com/a",
		});
	});

	it("in common are named on a request, except private ones", async () => {
		const { t, ada, bob, cat } = await threeFriends();
		const dan = await signUp(t, "dan");
		const eve = await signUp(t, "eve");
		for (const other of [bob, cat, eve]) await befriend(t, dan.id, other.id);
		await dan.as.mutation(api.friendships.sendRequest, { addresseeId: ada.id });
		const mutual = async () =>
			(await ada.as.query(api.friendships.listPending, {}))[0]?.mutualFriends;
		expect((await mutual())?.toSorted()).toEqual(["bob", "cat"]);
		await t.run((ctx) =>
			ctx.db.patch(cat.id, { profileVisibility: "private" })
		);
		expect(await mutual()).toEqual(["bob"]);
	});

	it("show what they said about their own highlight in the feed", async () => {
		const { ada, bob, cat } = await threeFriends();
		const { _id } = await highlight(bob, "a passage", "friends");
		await say(cat, _id, "nice");
		await say(bob, _id, "why I marked it");
		const { items } = await ada.as.query(api.feed.home, {});
		expect(items).toMatchObject([
			{
				commentCount: 2,
				comment: { content: "why I marked it", author: { name: "bob" } },
			},
		]);
	});
});

describe("search across an item", () => {
	const find = async (user: User, q: string, mine?: boolean) => {
		const { results, complete } = await user.as.query(api.search.search, {
			q,
			mine,
		});
		return { complete, found: results.map((r) => r.content).toSorted() };
	};

	it("needs every word, in any order, wherever they are", async () => {
		const { ada, bob } = await threeFriends();
		const url = "https://example.com/essay";
		await ada.as.mutation(api.bookmarks.create, {
			url,
			title: "Walden",
			tags: ["nature"],
		});
		await highlight(ada, "simplify your life", "private", url);
		const { _id } = await highlight(ada, "simplify nothing", "private");
		await say(ada, _id, "an odd remark");
		expect(await find(ada, "life walden nat")).toEqual({
			complete: true,
			found: ["simplify your life"],
		});
		expect(await find(ada, "remark simplify")).toEqual({
			complete: true,
			found: ["an odd remark"],
		});
		// Only the last word may be unfinished.
		expect((await find(ada, "simpl life")).complete).toBe(false);
		expect(await find(ada, "simplify life unheard")).toEqual({
			complete: false,
			found: ["simplify your life"],
		});
		expect((await find(bob, "walden simplify")).found).not.toContain(
			"simplify your life"
		);
	});

	it("includes friends' pages they share, unless only one's own are wanted", async () => {
		const { t, ada, bob } = await threeFriends();
		const eve = await signUp(t, "eve");
		const saved = (
			user: User,
			title: string,
			visibility: "private" | "friends"
		) =>
			user.as.mutation(api.bookmarks.create, {
				url: `https://example.com/${title.replaceAll(" ", "-")}`,
				title,
				visibility,
			});
		await saved(ada, "quokka mine", "private");
		await saved(bob, "quokka shared", "friends");
		await saved(bob, "quokka hidden", "private");
		await saved(eve, "quokka stranger", "friends");
		await highlight(bob, "quokka passage", "public");
		expect((await find(ada, "quokka")).found).toEqual([
			"quokka mine",
			"quokka passage",
			"quokka shared",
		]);
		expect((await find(ada, "quokka", true)).found).toEqual(["quokka mine"]);
	});

	it("never matches on tags or titles of someone else that are hidden", async () => {
		const { ada, bob } = await threeFriends();
		const url = "https://example.com/z";
		await bob.as.mutation(api.bookmarks.create, {
			url,
			title: "Zanzibar",
			tags: ["favorites"],
			visibility: "private",
		});
		await highlight(bob, "plain words", "friends", url);
		expect((await find(ada, "plain zanzibar")).complete).toBe(false);
		expect((await find(ada, "plain favorites")).complete).toBe(false);
		expect((await find(bob, "plain zanzibar")).complete).toBe(true);
	});
});
