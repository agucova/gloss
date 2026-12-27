import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";

import { components, internal } from "./_generated/api";
import {
	action,
	internalQuery,
	mutation,
	query,
	type QueryCtx,
} from "./_generated/server";
import { describeSync } from "./curiusOutbox";
import { closeAccount } from "./lib/account";
import {
	DEFAULT_AUDIENCE,
	fallbackVisibility,
	getViewer,
	pageTitle,
	visibleBookmarkCount,
	visibleLevels,
} from "./lib/audience";
import { getAuthenticatedUser, requireAuth } from "./lib/auth";
import { listOwnBookmarks, listVisibleBookmarks } from "./lib/bookmarks";
import { presentItem } from "./lib/curiusCopy";
import { findConnection, getControlFor } from "./lib/curiusSync";
import { getFriendIds, getRelationship, publicUser } from "./lib/friends";
import { assertMaxLength, clampLimit, LIMITS } from "./lib/limits";
import { assertWithinLimit } from "./lib/ratelimit";
import { mergeNewestFirst, parseTimeCursor, savedTime } from "./lib/recency";
import { getCounts, visibleHighlightCount } from "./lib/stats";
import { listTagsWithCounts, listVisibleTags } from "./lib/tags";
import { safeProfileUrl } from "./lib/url";
import { normalizeUsername, usernameProblem } from "./lib/username";
import { visibilityValidator } from "./lib/validators";
import { canViewProfile } from "./lib/visibility";

function findByUsername(ctx: QueryCtx, username: string) {
	return ctx.db
		.query("users")
		.withIndex("by_username", (q) => q.eq("username", username))
		.first();
}

export const checkUsername = query({
	args: { username: v.string() },
	handler: async (ctx, args) => {
		const username = normalizeUsername(args.username);
		const problem = usernameProblem(username);
		if (problem) return { available: false, reason: problem };
		return (await findByUsername(ctx, username))
			? { available: false, reason: "That username is taken." }
			: { available: true, reason: null };
	},
});

export const getMe = query({
	args: {},
	handler: async (ctx) => {
		const auth = await getAuthenticatedUser(ctx);
		if (!auth) return null;

		const user = await ctx.db.get(auth.userId);
		if (!user) return null;

		const counts = await getCounts(ctx, auth.userId);
		const friendIds = await getFriendIds(ctx, auth.userId);
		return {
			...user,
			highlightCount: visibleHighlightCount(counts, true, false),
			bookmarkCount: counts.bookmarks,
			friendCount: friendIds.length,
		};
	},
});

/** The caller's id, for actions, which can't read the database themselves. */
export const getMyIdInternal = internalQuery({
	args: {},
	handler: async (ctx) => (await getAuthenticatedUser(ctx))?.userId ?? null,
});

// Internal variant for API-key-authenticated HTTP actions.
export const getByUserInternal = internalQuery({
	args: { userId: v.id("users") },
	handler: async (ctx, args) => {
		return ctx.db.get(args.userId);
	},
});

export const updateProfile = mutation({
	args: {
		name: v.optional(v.string()),
		bio: v.optional(v.string()),
		website: v.optional(v.string()),
		twitterHandle: v.optional(v.string()),
		githubHandle: v.optional(v.string()),
		image: v.optional(v.string()),
	},
	handler: async (ctx, args) => {
		const { userId } = await requireAuth(ctx);

		assertMaxLength("Name", args.name, LIMITS.name);
		assertMaxLength("Bio", args.bio, LIMITS.bio);
		assertMaxLength("Website", args.website, LIMITS.website);
		assertMaxLength("Twitter handle", args.twitterHandle, LIMITS.handle);
		assertMaxLength("GitHub handle", args.githubHandle, LIMITS.handle);
		assertMaxLength("Image URL", args.image, LIMITS.url);

		const updates: Record<string, unknown> = { updatedAt: Date.now() };
		if (args.name !== undefined) {
			if (!args.name.trim()) throw new ConvexError("Name can't be empty.");
			updates.name = args.name.trim();
		}
		if (args.bio !== undefined) updates.bio = args.bio;
		// An empty string clears the field; anything else has to survive
		// safeProfileUrl, which rejects schemes that execute. Without this the
		// profile page renders whatever is stored as a raw href, and profiles
		// are public by default.
		if (args.website !== undefined) {
			if (args.website.trim() === "") {
				updates.website = undefined;
			} else {
				const safe = safeProfileUrl(args.website);
				if (!safe) {
					throw new ConvexError("Website must be an http:// or https:// URL.");
				}
				updates.website = safe;
			}
		}
		if (args.twitterHandle !== undefined)
			updates.twitterHandle = args.twitterHandle;
		if (args.githubHandle !== undefined)
			updates.githubHandle = args.githubHandle;
		// Loaded by everyone who sees the profile, so it has to be a web image.
		if (args.image !== undefined) {
			const image = safeProfileUrl(args.image);
			if (args.image.trim() && !image?.startsWith("https:")) {
				throw new ConvexError("Image must be an https:// URL.");
			}
			updates.image = image ?? undefined;
		}

		await ctx.db.patch(userId, updates);
		return userId;
	},
});

/** As much about Curius as a page needs to know, which isn't why. */
async function summarizeSync(
	ctx: QueryCtx,
	connection: Doc<"curiusCredentials">
): Promise<"ok" | "login" | "trouble"> {
	const { state } = (await describeSync(ctx, connection)).sync;
	return state === "ok" || state === "login" ? state : "trouble";
}

export const getSettings = query({
	args: {},
	handler: async (ctx) => {
		const auth = await getAuthenticatedUser(ctx);
		if (!auth) return null;

		const user = await ctx.db.get(auth.userId);
		if (!user) return null;
		const connection = await findConnection(ctx, user._id);
		const { writes } = await getControlFor(ctx, user._id);

		return {
			profileVisibility: user.profileVisibility ?? "public",
			highlightsVisibility: user.highlightsVisibility ?? "friends",
			bookmarksVisibility: user.bookmarksVisibility ?? DEFAULT_AUDIENCE,
			highlightDisplayFilter: user.highlightDisplayFilter ?? "friends",
			commentDisplayMode: user.commentDisplayMode ?? "collapsed",
			themePreference: user.themePreference ?? "system",
			// The extension needs these on every page, and gets them here.
			savingToCurius: writes !== "unavailable",
			sendNewSaves: connection?.sendNewSaves ?? null,
			firstSendShown: user.curiusFirstSendShown ?? false,
			curiusSync: connection && (await summarizeSync(ctx, connection)),
		};
	},
});

export const updateSettings = mutation({
	args: {
		profileVisibility: v.optional(visibilityValidator),
		highlightsVisibility: v.optional(visibilityValidator),
		bookmarksVisibility: v.optional(visibilityValidator),
		highlightDisplayFilter: v.optional(
			v.union(v.literal("anyone"), v.literal("friends"), v.literal("me"))
		),
		commentDisplayMode: v.optional(
			v.union(v.literal("expanded"), v.literal("collapsed"))
		),
		themePreference: v.optional(
			v.union(v.literal("light"), v.literal("dark"), v.literal("system"))
		),
	},
	handler: async (ctx, args) => {
		const { userId } = await requireAuth(ctx);

		const updates: Record<string, unknown> = { updatedAt: Date.now() };
		if (args.profileVisibility !== undefined)
			updates.profileVisibility = args.profileVisibility;
		if (args.highlightsVisibility !== undefined)
			updates.highlightsVisibility = args.highlightsVisibility;
		if (args.bookmarksVisibility !== undefined) {
			updates.bookmarksVisibility = args.bookmarksVisibility;
			// Only new pages follow the change. Older ones without an audience
			// of their own keep the one they had.
			const user = await ctx.db.get(userId);
			updates.olderBookmarksVisibility = user && fallbackVisibility(user);
			updates.signupDefaultNarrowed = undefined;
		}
		if (args.highlightDisplayFilter !== undefined)
			updates.highlightDisplayFilter = args.highlightDisplayFilter;
		if (args.commentDisplayMode !== undefined)
			updates.commentDisplayMode = args.commentDisplayMode;
		if (args.themePreference !== undefined)
			updates.themePreference = args.themePreference;

		await ctx.db.patch(userId, updates);
		return { success: true };
	},
});

export const setUsername = mutation({
	args: { username: v.string() },
	handler: async (ctx, args) => {
		const { userId } = await requireAuth(ctx);

		await assertWithinLimit(ctx, "usernameChange", userId);

		const normalized = normalizeUsername(args.username);
		const problem = usernameProblem(normalized);
		if (problem) throw new ConvexError(problem);

		const existing = await findByUsername(ctx, normalized);
		if (existing && existing._id !== userId) {
			throw new ConvexError("Username already taken");
		}

		await ctx.db.patch(userId, { username: normalized, updatedAt: Date.now() });
		return { success: true };
	},
});

/** Load a user whose profile the caller may see, or null for no access. */
async function viewUser(ctx: QueryCtx, userId: Id<"users">) {
	const auth = await getAuthenticatedUser(ctx);
	const viewerId = auth?.userId ?? null;
	const user = await ctx.db.get(userId);
	if (!user || (await canViewProfile(ctx, viewerId, user)) === "none") {
		return { user: null, viewer: "stranger" as const };
	}
	return { user, viewer: await getViewer(ctx, viewerId, userId) };
}

export const getByUsername = query({
	args: { username: v.string() },
	handler: async (ctx, args) => {
		const user = await findByUsername(ctx, normalizeUsername(args.username));
		if (!user) return null;

		const auth = await getAuthenticatedUser(ctx);
		const viewerId = auth?.userId ?? null;
		const access = await canViewProfile(ctx, viewerId, user);
		if (access === "none") return null;

		const { relationship, friendshipId } = await getRelationship(
			ctx,
			viewerId,
			user._id
		);
		const isOwnProfile = relationship === "self";
		const isFriend = relationship === "friends";
		const viewer = await getViewer(ctx, viewerId, user._id);
		const counts = await getCounts(ctx, user._id);
		const bookmarkCount = visibleBookmarkCount(counts, user, viewer);
		const friendIds = await getFriendIds(ctx, user._id);

		return {
			_id: user._id,
			name: user.name,
			username: user.username,
			bio: user.bio,
			website: user.website,
			twitterHandle: user.twitterHandle,
			githubHandle: user.githubHandle,
			image: user.image,
			profileVisibility: user.profileVisibility ?? "public",
			highlightCount: visibleHighlightCount(counts, isOwnProfile, isFriend),
			bookmarkCount,
			friendCount: friendIds.length,
			isOwnProfile,
			isFriend,
			relationship,
			friendshipId,
			// Even when the setting hides them, some may be shared one by one.
			canViewBookmarks:
				bookmarkCount > 0 || visibleLevels(user, viewer).includes(undefined),
		};
	},
});

const MAX_PEOPLE = 20;

/**
 * Find people to befriend, by name or username prefix or by exact email.
 *
 * Private profiles stay out unless the two already have a connection, because
 * their owner asked not to be found. Emails are matched but never returned.
 */
export const searchPeople = query({
	args: { q: v.string() },
	handler: async (ctx, args) => {
		const auth = await getAuthenticatedUser(ctx);
		const q = args.q.trim().slice(0, LIMITS.searchQuery).replace(/^@/, "");
		if (!auth || q.length < 2) return [];

		const handle = q.toLowerCase();
		const byEmail = q.includes("@")
			? await ctx.db
					.query("users")
					.withIndex("by_email", (r) => r.eq("email", handle))
					.take(1)
			: [];
		const byUsername = await ctx.db
			.query("users")
			.withIndex("by_username", (r) =>
				r.gte("username", handle).lt("username", `${handle}\uffff`)
			)
			.take(MAX_PEOPLE);
		const byName = await ctx.db
			.query("users")
			.withSearchIndex("search_name", (r) => r.search("name", q))
			.take(MAX_PEOPLE);

		const candidates = new Map(
			[...byEmail.filter((u) => u.emailVerified), ...byUsername, ...byName]
				.filter((u) => u._id !== auth.userId && !u.banned)
				.map((u) => [u._id, u])
		);
		const people = await Promise.all(
			[...candidates.values()].map(async (user) => ({
				hidden: user.profileVisibility === "private",
				person: {
					...publicUser(user),
					...(await getRelationship(ctx, auth.userId, user._id)),
				},
			}))
		);
		return people
			.filter((p) => !p.hidden || p.person.relationship !== "none")
			.slice(0, MAX_PEOPLE)
			.map((p) => p.person);
	},
});

export const getUserHighlights = query({
	args: {
		userId: v.id("users"),
		paginationOpts: paginationOptsValidator,
		search: v.optional(v.string()),
	},
	handler: async (ctx, args) => {
		const { user, viewer } = await viewUser(ctx, args.userId);
		if (!user) return { page: [], isDone: true, continueCursor: "" };

		// Read each audience on its own, so rows the viewer can't see never use
		// up a page.
		const visible: Doc<"highlights">["visibility"][] = ["public"];
		if (viewer !== "stranger") visible.push("friends");
		if (viewer === "owner") visible.push("private");

		const present = (rows: Doc<"highlights">[]) =>
			Promise.all(
				rows.map(async (h) => ({
					...(await presentItem(ctx, h, viewer === "owner")),
					title: await pageTitle(ctx, h, viewer),
				}))
			);

		const search = args.search?.trim().slice(0, LIMITS.searchQuery);
		if (search) {
			const hits = await Promise.all(
				visible.map((visibility) =>
					ctx.db
						.query("highlights")
						.withSearchIndex("search_content", (q) =>
							q
								.search("searchContent", search)
								.eq("userId", args.userId)
								.eq("visibility", visibility)
						)
						.take(50)
				)
			);
			return {
				page: await present(
					hits
						.flat()
						.toSorted((a, b) => savedTime(b) - savedTime(a))
						.slice(0, 50)
				),
				isDone: true,
				continueCursor: "",
			};
		}

		const cursor = parseTimeCursor(args.paginationOpts.cursor);
		const result = await mergeNewestFirst(
			visible.map((visibility) =>
				ctx.db
					.query("highlights")
					.withIndex("by_userId_visibility_savedAt", (q) =>
						q
							.eq("userId", args.userId)
							.eq("visibility", visibility)
							.lte("savedAt", cursor.before)
					)
					.order("desc")
			),
			clampLimit(args.paginationOpts.numItems, 20, 100),
			cursor
		);
		return { ...result, page: await present(result.page) };
	},
});

export const getUserBookmarks = query({
	args: {
		userId: v.id("users"),
		paginationOpts: paginationOptsValidator,
		tagId: v.optional(v.id("tags")),
		search: v.optional(v.string()),
	},
	handler: async (ctx, args) => {
		const { user, viewer } = await viewUser(ctx, args.userId);
		if (!user) return { page: [], isDone: true, continueCursor: "" };
		return viewer === "owner"
			? listOwnBookmarks(ctx, args)
			: listVisibleBookmarks(ctx, { ...args, owner: user, viewer });
	},
});

export const getUserTags = query({
	args: { userId: v.id("users") },
	handler: async (ctx, args) => {
		const { user, viewer } = await viewUser(ctx, args.userId);
		if (!user) return [];
		return viewer === "owner"
			? listTagsWithCounts(ctx, args.userId)
			: listVisibleTags(ctx, user, viewer);
	},
});

export const getUserFriends = query({
	args: { userId: v.id("users") },
	handler: async (ctx, args) => {
		// Require auth: previously this was unauthenticated and let anyone
		// enumerate any user's friend graph from outside the app.
		const auth = await getAuthenticatedUser(ctx);
		if (!auth) return [];

		const targetUser = await ctx.db.get(args.userId);
		if (!targetUser) return [];

		const access = await canViewProfile(ctx, auth.userId, targetUser);
		if (access === "none") return [];

		const friendIds = await getFriendIds(ctx, args.userId);
		const friends = await Promise.all(friendIds.map((id) => ctx.db.get(id)));
		return friends.filter((f) => f !== null).map(publicUser);
	},
});

// ─── Account ────────────────────────────────────────

/**
 * Permanently delete the caller's account. The username is typed as a
 * confirmation; accounts that never chose one confirm with an empty string.
 */
export const deleteAccount = mutation({
	args: { confirmUsername: v.string() },
	handler: async (ctx, args) => {
		const { userId, authId } = await requireAuth(ctx);
		const user = await ctx.db.get(userId);
		if (!user) throw new ConvexError("Account not found");
		if (normalizeUsername(args.confirmUsername) !== (user.username ?? "")) {
			throw new ConvexError("That doesn't match your username.");
		}

		for (const model of ["session", "account", "passkey"] as const) {
			let cursor: string | null = null;
			let isDone = false;
			while (!isDone) {
				const result = (await ctx.runMutation(
					components.betterAuth.adapter.deleteMany,
					{
						input: { model, where: [{ field: "userId", value: authId }] },
						paginationOpts: { numItems: 200, cursor },
					}
				)) as { isDone: boolean; continueCursor: string };
				({ isDone, continueCursor: cursor } = result);
			}
		}
		await ctx.runMutation(components.betterAuth.adapter.deleteOne, {
			input: { model: "user", where: [{ field: "_id", value: authId }] },
		});

		await closeAccount(ctx, user);
		return { success: true };
	},
});

/**
 * Everything the caller owns, as a JSON document ready to save to a file.
 *
 * Returned as text because Convex caps arrays at 8,192 items, fewer than a
 * long-time Curius user can bring over.
 */
export const exportData = action({
	args: {},
	handler: async (ctx): Promise<string> => {
		const userId: Id<"users"> | null = await ctx.runQuery(
			internal.users.getMyIdInternal,
			{}
		);
		if (!userId) throw new ConvexError("Authentication required");
		await ctx.runMutation(internal.account.consumeExportBudget, { userId });

		const profile: object | null = await ctx.runQuery(
			internal.account.exportProfile,
			{ userId }
		);
		const data: Record<string, unknown> = {
			exportedAt: new Date().toISOString(),
			...profile,
		};
		for (const kind of ["highlights", "bookmarks", "comments"] as const) {
			const rows: object[] = [];
			let cursor: string | null = null;
			do {
				const page: { rows: object[]; cursor: string | null } =
					await ctx.runQuery(internal.account.exportPage, {
						userId,
						kind,
						cursor,
					});
				rows.push(...page.rows);
				cursor = page.cursor;
			} while (cursor);
			data[kind] = rows;
		}
		return JSON.stringify(data, null, 2);
	},
});
