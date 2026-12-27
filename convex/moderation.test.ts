import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Id } from "./_generated/dataModel";

import { api, internal } from "./_generated/api";
import {
	sessionOf,
	setupAuth,
	signIn as openLink,
	stubAuthEnv,
} from "./authkit.helpers";
import * as moderation from "./moderation";
import {
	befriend,
	firstPage,
	highlight,
	signUp,
	stubCuriusEnv,
	type T,
	type User,
} from "./testkit.helpers";

const url = "https://example.com/a";
const email = "ada@example.com";

beforeEach(() => {
	stubCuriusEnv();
	stubAuthEnv();
});
afterEach(() => {
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

const signIn = (t: T) => openLink(t, email);
const ban = (t: T, who = "ada") =>
	t.mutation(internal.moderation.ban, { who, reason: "spam" });
const unban = (t: T, who = "ada") =>
	t.mutation(internal.moderation.unban, { who });

/** Ada signs up for real, so that she has sessions to lose. */
async function signUpAda(t: T): Promise<User & { cookie: string }> {
	const cookie = await signIn(t);
	if (!cookie) throw new Error("Not signed in");
	const { user } = await sessionOf(t, cookie);
	const as = t.withIdentity({ subject: user.id });
	await as.mutation(api.users.setUsername, { username: "ada" });
	const me = await as.query(api.users.getMe, {});
	if (!me) throw new Error("No account");
	return { id: me._id, as, cookie };
}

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

/** All someone can ask that may show another person's things. */
async function everything(
	{ query }: Pick<User["as"], "query">,
	ada: Id<"users">,
	highlightIds: Id<"highlights">[],
	urlHash: string
) {
	const paginationOpts = firstPage;
	const lists = { userId: ada, paginationOpts };
	const bucket = { urlHashPrefix: urlHash.slice(0, 4) };
	return {
		profile: await query(api.users.getByUsername, { username: "ada" }),
		highlights: await query(api.users.getUserHighlights, lists),
		highlightSearch: await query(api.users.getUserHighlights, {
			...lists,
			search: "zebra",
		}),
		bookmarks: await query(api.users.getUserBookmarks, lists),
		tags: await query(api.users.getUserTags, { userId: ada }),
		friendsOfAda: await query(api.users.getUserFriends, { userId: ada }),
		people: await query(api.users.searchPeople, { q: "ada" }),
		home: await query(api.feed.home, {}),
		feedHighlights: await query(api.feed.feedHighlights, { paginationOpts }),
		feedBookmarks: await query(api.feed.feedBookmarks, { paginationOpts }),
		forYou: await query(api.feed.forYou, {}),
		search: await query(api.search.search, { q: "zebra", limit: 50 }),
		onPage: await query(api.highlights.getByUrl, { url }),
		inBucket: await query(api.highlights.getByUrl, bucket),
		comments: await Promise.all(
			highlightIds.map((highlightId) =>
				query(api.comments.getForHighlight, { highlightId })
			)
		),
		friends: await query(api.friendships.listFriends, {}),
		mentionable: await query(api.friendships.searchFriends, { q: "a" }),
		pending: await query(api.friendships.listPending, {}),
		sent: await query(api.friendships.listSent, {}),
		later: await query(api.bookmarks.listReadLater, {}),
		library: await query(api.library.pages, {
			paginationOpts,
			withFriends: true,
		}),
	};
}

describe("banning someone", () => {
	it("hides all of theirs from everyone, and unbanning brings it back", async () => {
		const t = setupAuth();
		const ada = await signUpAda(t);
		await ada.as.mutation(api.users.updateProfile, { name: "Ada Zebra" });
		const [bob, cat, dan, eve] = [
			await signUp(t, "bob", { highlightDisplayFilter: "anyone" }),
			await signUp(t, "cat"),
			await signUp(t, "dan"),
			await signUp(t, "eve", { highlightDisplayFilter: "anyone" }),
		];
		await befriend(t, ada.id, bob.id);
		await befriend(t, ada.id, cat.id);
		await befriend(t, bob.id, cat.id);
		await ada.as.mutation(api.friendships.sendRequest, { addresseeId: dan.id });
		await eve.as.mutation(api.friendships.sendRequest, { addresseeId: ada.id });

		const shared = await highlight(ada, "zebra shared", "friends");
		const open = await highlight(ada, "zebra open", "public");
		await ada.as.mutation(api.bookmarks.create, {
			url,
			title: "Zebra page",
			tags: ["zebra-tag"],
			visibility: "public",
		});
		await bob.as.mutation(api.bookmarks.create, { url, tags: ["to-read"] });
		const byBob = await highlight(bob, "bob's own words", "public");
		await say(ada, byBob._id, "zebra remark", [bob.id]);
		await say(cat, byBob._id, "plain remark", [ada.id]);
		await say(cat, open._id, "under a zebra passage");

		const ids = [shared._id, open._id, byBob._id];
		const views = async () =>
			Object.fromEntries(
				await Promise.all(
					Object.entries({ bob, cat, dan, eve, nobody: { as: t } }).map(
						async ([name, { as }]) =>
							[name, await everything(as, ada.id, ids, open.urlHash)] as const
					)
				)
			);
		const before = await views();
		for (const [name, view] of Object.entries(before)) {
			expect([name, JSON.stringify(view)]).toEqual([
				name,
				expect.stringMatching(/zebra/i),
			]);
		}

		await ban(t);
		const during = await views();
		for (const view of Object.values(during)) {
			// The one search that names it doesn't return the query.
			expect(JSON.stringify(view)).not.toMatch(/zebra/i);
			expect(JSON.stringify(view)).not.toContain(ada.id);
		}
		// Other people's things stay.
		expect(JSON.stringify(during.eve)).toContain("bob's own words");
		expect(JSON.stringify(during.eve)).toContain("plain remark");
		await expect(say(bob, open._id, "hello?")).rejects.toThrow("not found");
		await expect(
			dan.as.mutation(api.friendships.sendRequest, { addresseeId: ada.id })
		).rejects.toThrow("not found");

		await unban(t);
		expect(await views()).toEqual(before);
	});

	it("can't crowd out what others made public", async () => {
		const t = setupAuth();
		const ada = await signUpAda(t);
		const eve = await signUp(t, "eve", { highlightDisplayFilter: "anyone" });
		const bob = await signUp(t, "bob");
		await highlight(bob, "quokka by bob", "public");
		const { selector, urlHash } = await highlight(ada, "quokka", "public");
		await t.run(async (ctx) => {
			for (let i = 0; i < 510; i++) {
				await ctx.db.insert("highlights", {
					userId: ada.id,
					url,
					urlHash,
					selector,
					text: "quokka",
					searchContent: "quokka",
					visibility: "public",
				});
			}
		});
		await ban(t);
		const onPage = await eve.as.query(api.highlights.getByUrl, { url });
		const inBucket = await eve.as.query(api.highlights.getByUrl, {
			urlHashPrefix: urlHash.slice(0, 4),
		});
		const { results } = await eve.as.query(api.search.search, { q: "quokka" });
		expect(onPage).toMatchObject([{ text: "quokka by bob" }]);
		expect(inBucket).toMatchObject({
			items: [{ text: "quokka by bob" }],
			truncated: false,
		});
		expect(results).toMatchObject([{ content: "quokka by bob" }]);
	});

	it("ends sessions, keys and logins at once, for good", async () => {
		const t = setupAuth();
		const ada = await signUpAda(t);
		const other = (await signIn(t)) ?? "";
		const { key } = await ada.as.mutation(api.apiKeys.create, { name: "cli" });
		const withKey = () =>
			t.fetch("/api/users/me", { headers: { Authorization: `Bearer ${key}` } });
		expect((await withKey()).status).toBe(200);
		await t.run((ctx) =>
			ctx.db.insert("cliAuthPending", {
				codeChallenge: "x",
				redirectUri: "http://127.0.0.1:1/callback",
				state: "s",
				authCode: "code",
				userId: ada.id,
				expiresAt: Date.now() + 60_000,
			})
		);

		expect(await ban(t)).toEqual({
			account: "ada",
			sessionsEnded: 2,
			apiKeysRevoked: 1,
			curiusSendingStopped: false,
		});
		expect(await sessionOf(t, ada.cookie)).toBeNull();
		expect(await sessionOf(t, other)).toBeNull();
		expect(await signIn(t)).toBeNull();
		expect((await withKey()).status).toBe(401);
		expect(
			await t.run((ctx) => ctx.db.query("cliAuthPending").collect())
		).toEqual([]);
		// The token from before the ban is still valid for a few minutes.
		expect(await ada.as.query(api.users.getMe, {})).toBeNull();
		await expect(highlight(ada, "x", "public")).rejects.toThrow(
			"Authentication required"
		);

		await unban(t);
		expect(await sessionOf(t, ada.cookie)).toBeNull();
		expect((await withKey()).status).toBe(401);
		const again = await signIn(t);
		expect((await sessionOf(t, again ?? "")).user.email).toBe(email);
	});

	it("stops sending to Curius, also what waits, and leaves removals", async () => {
		const t = setupAuth();
		const ada = await signUpAda(t);
		await t.run(async (ctx) => {
			await ctx.db.insert("curiusControl", {
				writes: "on",
				writesChangedAt: 0,
				reads: "on",
				readsChangedAt: 0,
			});
			await ctx.db.insert("curiusCredentials", {
				userId: ada.id,
				curiusUserId: "7",
				connectedAt: 1,
				sendNewSaves: true,
			});
			await ctx.db.insert("curiusOutbox", {
				userId: ada.id,
				urlHash: "gone",
				kind: "deleteHighlight",
				curiusId: "1",
				operationId: "1",
				attempts: 0,
				rejections: 0,
				queuedAt: 1,
				nextAttemptAt: 1,
			});
		});
		await highlight(ada, "x", "public", url, { toCurius: true });
		const held = await ada.as.mutation(api.bookmarks.create, {
			url: "https://example.com/held",
			visibility: "public",
			toCurius: true,
			hold: true,
		});
		const jobs = async () =>
			(await t.run((ctx) => ctx.db.query("curiusOutbox").collect())).map(
				(job) => job.kind
			);
		expect(await jobs()).toEqual(["deleteHighlight", "saveHighlight"]);

		expect(await ban(t)).toMatchObject({ curiusSendingStopped: true });
		expect(await jobs()).toEqual(["deleteHighlight"]);
		await t.mutation(internal.bookmarks.releaseHold, {
			id: held._id,
			until: held.held?.until ?? 0,
		});
		await unban(t);
		expect(await jobs()).toEqual(["deleteHighlight"]);
		const [connection] = await t.run((ctx) =>
			ctx.db.query("curiusCredentials").collect()
		);
		expect(connection?.sendNewSaves).toBe(false);
	});

	it("finds people by username or email, and says when it can't", async () => {
		const t = setupAuth();
		const ada = await signUpAda(t);
		const isBanned = async () =>
			(await t.run((ctx) => ctx.db.get(ada.id)))?.banned === true;
		for (const who of ["ada", "@Ada", " ADA@example.com "]) {
			await ban(t, who);
			await ban(t, who);
			expect(await isBanned()).toBe(true);
			await unban(t, who);
			await unban(t, who);
			expect(await isBanned()).toBe(false);
		}
		for (const who of ["nobody", "", "@", "x@example.com"]) {
			await expect(ban(t, who)).rejects.toThrow("No account");
		}
		await expect(
			t.mutation(internal.moderation.ban, { who: "ada", reason: " " })
		).rejects.toThrow("Give a reason");
		expect(await isBanned()).toBe(false);
	});

	it("can only be done from the command line", () => {
		for (const fn of Object.values(moderation)) {
			expect("isInternal" in fn && fn.isInternal).toBe(true);
			expect("isPublic" in fn).toBe(false);
		}
	});
});
