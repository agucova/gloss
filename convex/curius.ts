import { CuriusError } from "@gloss/curius/errors";
import { causeOf } from "@gloss/curius/health";
import { ConvexError, type Infer, v } from "convex/values";

import type { Id } from "./_generated/dataModel";

import { internal } from "./_generated/api";
import {
	action,
	internalMutation,
	mutation,
	type MutationCtx,
	query,
	type QueryCtx,
} from "./_generated/server";
import { describeSync } from "./curiusOutbox";
import { getAuthenticatedUser, requireAuth } from "./lib/auth";
import { currentKeyVersion, readSession } from "./lib/curiusSession";
import {
	deleteSessions,
	dropJob,
	findConnection,
	findConnectionRow,
	findLeftover,
	findCuriusOwner,
	forgetAccount,
	getControlFor,
	getTimings,
	isBlocked,
	isHeld,
	removeBookmarkCopy,
	removeHighlightCopy,
	removePage,
	sendsNewSaves,
	withdrawSaves,
} from "./lib/curiusSync";
import { withNewSession } from "./lib/curiusTransport";
import { publicUser } from "./lib/friends";
import { LIMITS, truncate } from "./lib/limits";
import { assertWithinLimit } from "./lib/ratelimit";
import { importedDate } from "./lib/recency";
import { getCounts } from "./lib/stats";
import { hashPage, normalizeUrl, parseBucket, safeProfileUrl } from "./lib/url";
import { visibilityValidator } from "./lib/validators";
import { canViewProfile } from "./lib/visibility";

/**
 * Curius, as clients see it. See docs/curius-experience.md.
 *
 * The extension hands over the user's Curius session once. From then on the
 * server does all the reading and writing, in curiusWorker.ts. A session is
 * stored sealed, and no function returns one in any form.
 *
 * Curius tells us whose session it is, so a connected account is verified. It
 * may point out that two people know each other, but never makes them friends.
 */

const MINUTE = 60 * 1000;
const FRIENDS_STALE_MS = 15 * MINUTE;
/** How long friends' saves are kept without a refresh. */
const FRIENDS_TTL_MS = 14 * 24 * 60 * MINUTE;
const MAX_LABEL = 200;
const MAX_TO_READ_PAGES = 20;

// ─── Connecting ─────────────────────────────────────

type ConnectResult =
	| { ok: true; reconnected: boolean }
	| { error: "login" | "unreachable" | "taken" | "changed" };

/**
 * Check a Curius session from the extension, and keep it until the user
 * confirms the account (`getPending`, `confirmConnect`). If that account is
 * already connected, this logs it in again and nothing needs confirming.
 */
export const beginConnect = action({
	// Deliberately loose: Convex quotes arguments it rejects, and an error
	// about this one would put someone's login in the logs. Typed for callers
	// by `CuriusSession` in @gloss/curius/session.
	args: { session: v.any() },
	handler: async (ctx, args): Promise<ConnectResult> => {
		const session = readSession(args.session);
		const userId: Id<"users"> | null = await ctx.runQuery(
			internal.users.getMyIdInternal,
			{}
		);
		if (!userId) throw new ConvexError("Authentication required");
		if (!session) return { error: "login" };
		// Fail before asking Curius anything if the answer couldn't be stored.
		currentKeyVersion();
		const person = await ctx.runMutation(internal.curiusSessions.begin, {
			userId,
		});
		if (!person) return { error: "unreachable" };

		try {
			const { value: account, sealed } = await withNewSession(
				ctx,
				{ userId, email: person.email },
				session,
				async (client) => {
					const { id, legacyId, handle, name } = await client.getAccount();
					const { received: pages } = await client.getSearchIndex(id);
					// The only way to count these is to list them.
					let toRead = 0;
					for (let page = 0; page < MAX_TO_READ_PAGES; page++) {
						if (toRead >= pages) break;
						const { received } = await client.getBookmarks(id, page, "toRead");
						if (received === 0) break;
						toRead += received;
					}
					return {
						curiusUserId: id,
						legacyUserId: legacyId ? String(legacyId) : undefined,
						handle: handle.slice(0, MAX_LABEL),
						name: name.slice(0, MAX_LABEL),
						counts: { pages, toRead, highlights: null },
					};
				}
			);
			const outcome: "taken" | "reconnected" | "pending" =
				await ctx.runMutation(internal.curiusSessions.store, {
					userId,
					sealed,
					account,
				});
			if (outcome === "taken") return { error: "taken" };
			return { ok: true, reconnected: outcome === "reconnected" };
		} catch (error) {
			if (error instanceof CuriusError) return { error: causeOf(error.reason) };
			throw error;
		}
	},
});

async function findPending(ctx: QueryCtx, userId: Id<"users">) {
	const sessions = await ctx.db
		.query("curiusSessions")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.collect();
	for (const { _id, pending } of sessions) {
		if (pending && pending.expiresAt > Date.now()) return { _id, pending };
	}
	return null;
}

/** The Curius account waiting for the user to confirm it. */
export const getPending = query({
	args: {},
	handler: async (ctx) => {
		const auth = await getAuthenticatedUser(ctx);
		const found = auth && (await findPending(ctx, auth.userId));
		if (!found) return null;
		const { name, handle, counts, expiresAt } = found.pending;
		return { name, handle, counts, expiresAt };
	},
});

/**
 * Connect the pending account and import its library.
 *
 * `visibility` is who will see the imported highlights. `sendNewSaves` is the
 * user's answer to whether new saves go to Curius too, passed only if they
 * were shown the question. Absent never means yes, and while saving is
 * unavailable the answer is ignored, so everyone is asked once it opens.
 */
export const confirmConnect = mutation({
	args: {
		visibility: visibilityValidator,
		sendNewSaves: v.optional(v.boolean()),
	},
	handler: async (ctx, args) => {
		const { userId } = await requireAuth(ctx);
		const found = await findPending(ctx, userId);
		if (!found) {
			throw new ConvexError("That took too long. Connect Curius again.");
		}
		const { curiusUserId, legacyUserId, handle, name, counts } = found.pending;
		const owner = await findCuriusOwner(ctx, curiusUserId);
		if (owner && owner !== userId) {
			throw new ConvexError(
				"That Curius account is connected to another Gloss account."
			);
		}

		// A pending account always differs from the one connected before, if any.
		await forgetAccount(ctx, userId);
		const previous = await findConnectionRow(ctx, userId);
		if (previous) await ctx.db.delete(previous._id);
		const sessions = await ctx.db
			.query("curiusSessions")
			.withIndex("by_userId", (q) => q.eq("userId", userId))
			.collect();
		for (const { _id } of sessions) {
			if (_id === found._id) await ctx.db.patch(_id, { pending: undefined });
			else await ctx.db.delete(_id);
		}

		const now = Date.now();
		const { writes } = await getControlFor(ctx, userId);
		const connectionId = await ctx.db.insert("curiusCredentials", {
			userId,
			curiusUserId,
			legacyUserId,
			curiusUsername: handle,
			displayName: name,
			connectedAt: now,
			sendNewSaves: writes === "unavailable" ? undefined : args.sendNewSaves,
			importVisibility: args.visibility,
			expectedLinks: counts.pages,
			feedSeenAt: now,
			feedRequestedAt: now,
		});
		await startImport(ctx, connectionId, userId);
		await ctx.scheduler.runAfter(0, internal.curiusWorker.refreshFriends, {
			userId,
		});
	},
});

/** Drop the login that was waiting to be confirmed. */
export const cancelConnect = mutation({
	args: {},
	handler: async (ctx) => {
		const { userId } = await requireAuth(ctx);
		await deleteSessions(ctx, userId, { onlyPending: true });
	},
});

/**
 * Forget the connection and its session. Imported items stay: they are the
 * user's now. Nothing on Curius changes.
 */
export const disconnect = mutation({
	args: {},
	handler: async (ctx) => {
		const { userId } = await requireAuth(ctx);
		await deleteSessions(ctx, userId);
		await forgetAccount(ctx, userId);
		const row = await findConnectionRow(ctx, userId);
		if (row) await ctx.db.delete(row._id);
	},
});

async function requireConnection(ctx: MutationCtx) {
	const { userId } = await requireAuth(ctx);
	const row = await findConnection(ctx, userId);
	if (!row) throw new ConvexError("Connect Curius first.");
	return row;
}

/** Connection, import and sync state, for every surface that shows them. */
export const getConnectionStatus = query({
	args: {},
	handler: async (ctx) => {
		const auth = await getAuthenticatedUser(ctx);
		if (!auth) return { connected: false as const, savingToCurius: false };
		const { userId } = auth;
		const { writes } = await getControlFor(ctx, userId);
		const savingToCurius = writes !== "unavailable";
		const row = await findConnectionRow(ctx, userId);
		if (!row) return { connected: false as const, savingToCurius };

		const user = await ctx.db.get(userId);
		const counts = await getCounts(ctx, userId);
		const { staleMs } = await getTimings(ctx, userId);
		const isStalled =
			row.lastImportStatus === "running" &&
			Date.now() - (row.updatedAt ?? 0) > staleMs;
		return {
			connected: true as const,
			handle: row.curiusUsername ?? "",
			name: row.displayName ?? row.curiusUsername ?? "",
			/** "stalled" is an interrupted import, which resumes by itself. */
			lastImportStatus: isStalled ? ("stalled" as const) : row.lastImportStatus,
			lastImportStartedAt: row.lastImportStartedAt,
			lastImportFinishedAt: row.lastImportFinishedAt,
			/** "login", "unreachable" or "changed". */
			lastImportError: row.lastImportError,
			linksProcessed: row.linksProcessed,
			highlightsImported: row.highlightsImported,
			expectedLinks: row.expectedLinks,
			dropped: row.dropped,
			missing: row.missing ?? [],
			/** What undoing the import would remove. */
			importedCounts: {
				pages: counts.importedPages ?? 0,
				highlights: counts.importedHighlights ?? 0,
			},
			undoing: row.undoing ?? false,
			savingToCurius,
			/** Null until the user has been asked. */
			sendNewSaves: row.sendNewSaves ?? null,
			firstSendShown: user?.curiusFirstSendShown ?? false,
			...(await describeSync(ctx, row)),
		};
	},
});

// ─── Import ─────────────────────────────────────────

async function startImport(
	ctx: MutationCtx,
	connectionId: Id<"curiusCredentials">,
	userId: Id<"users">
) {
	const now = Date.now();
	const runId = crypto.randomUUID();
	await ctx.db.patch(connectionId, {
		importJob: { runId, phase: "saved", page: 0, attempts: 0 },
		lastImportStatus: "running",
		lastImportStartedAt: now,
		lastImportFinishedAt: undefined,
		lastImportError: undefined,
		linksProcessed: 0,
		highlightsImported: 0,
		dropped: undefined,
		missing: undefined,
		updatedAt: now,
	});
	await ctx.scheduler.runAfter(0, internal.curiusWorker.importStep, {
		userId,
		runId,
	});
}

/** Import again, to pick up what was saved on Curius since. */
export const importAgain = mutation({
	args: {},
	handler: async (ctx) => {
		const row = await requireConnection(ctx);
		if (row.undoing) {
			throw new ConvexError("Your last import is still being removed.");
		}
		if (row.lastImportStatus === "running") return;
		if (row.trouble?.cause === "login") {
			throw new ConvexError("Log in to Curius again to import.");
		}
		await assertWithinLimit(ctx, "curiusImportAgain", row.userId);
		await startImport(ctx, row._id, row.userId);
	},
});

/**
 * Remove what imports brought in, except what the user has since made their
 * own (lib/imports.ts). Runs in batches; `getConnectionStatus` has `undoing`
 * and the falling `importedCounts`. Nothing on Curius changes.
 */
export const undoImport = mutation({
	args: {},
	handler: async (ctx) => {
		const row = await requireConnection(ctx);
		if (row.undoing) return;
		await ctx.db.patch(row._id, {
			undoing: true,
			importJob: undefined,
			lastImportStatus: undefined,
			missing: undefined,
			dropped: undefined,
		});
		await ctx.scheduler.runAfter(0, internal.curiusImport.undoBatch, {
			userId: row.userId,
			table: "comments",
			cursor: null,
		});
	},
});

// ─── Saving to Curius ───────────────────────────────

/** Turn sending new saves on or off, or answer the one-time question. */
export const setSendNewSaves = mutation({
	args: { on: v.boolean() },
	handler: async (ctx, { on }) => {
		const row = await requireConnection(ctx);
		const { writes } = await getControlFor(ctx, row.userId);
		if (on && writes === "unavailable") {
			throw new ConvexError("Saving to Curius isn't available right now.");
		}
		await ctx.db.patch(row._id, { sendNewSaves: on });
		if (!on) await withdrawSaves(ctx, row.userId);
	},
});

/** Remember that the user saw the "also on your Curius" message. */
export const markFirstSendShown = mutation({
	args: {},
	handler: async (ctx) => {
		const { userId } = await requireAuth(ctx);
		await ctx.db.patch(userId, { curiusFirstSendShown: true });
	},
});

/**
 * Remove just the copy on Curius of something Gloss put there: a highlight, a
 * bookmark, or the page that a deleted item left behind (`leftOnCurius`).
 *
 * A page has to be without highlights there. It stays if the user has added
 * something to it on Curius, and `createdByGloss` then turns false. For a
 * highlight, `leftOnCurius` says whether its page is now left over.
 */
export const removeCopy = mutation({
	args: {
		highlightId: v.optional(v.id("highlights")),
		bookmarkId: v.optional(v.id("bookmarks")),
		urlHash: v.optional(v.string()),
	},
	handler: async (ctx, { highlightId, bookmarkId, urlHash }) => {
		const { userId } = await requireAuth(ctx);
		if (highlightId) {
			const h = await ctx.db.get(highlightId);
			const isOwn = h?.userId === userId;
			if (!isOwn || (await removeHighlightCopy(ctx, h)) === "refused") {
				throw new ConvexError("Gloss can't remove this from Curius.");
			}
			await ctx.db.patch(h._id, { toCurius: false });
			return { leftOnCurius: await findLeftover(ctx, userId, h.urlHash) };
		}

		const b = bookmarkId && (await ctx.db.get(bookmarkId));
		let result: Awaited<ReturnType<typeof removeBookmarkCopy>> = "refused";
		if (b && b.userId === userId) result = await removeBookmarkCopy(ctx, b);
		else if (!bookmarkId && urlHash) {
			result = await removePage(ctx, userId, urlHash);
		}
		if (result === "has_highlights") {
			throw new ConvexError("Remove its highlights from Curius first.");
		}
		if (result === "refused") {
			throw new ConvexError("Gloss can't remove this from Curius.");
		}
		if (b) await ctx.db.patch(b._id, { toCurius: false });
		return { leftOnCurius: null };
	},
});

/** Send, or leave in Gloss, the saves that waited too long to go by themselves. */
export const resolveHeld = mutation({
	args: { send: v.boolean() },
	handler: async (ctx, { send }) => {
		const { userId } = await requireConnection(ctx);
		if (send && !(await sendsNewSaves(ctx, userId))) {
			throw new ConvexError("Saving to Curius is off.");
		}
		const now = Date.now();
		const timings = await getTimings(ctx, userId);
		const queue = await ctx.db
			.query("curiusOutbox")
			.withIndex("by_userId", (q) => q.eq("userId", userId))
			.take(1000);
		for (const job of queue.filter((j) => isHeld(j, now, timings))) {
			if (send) {
				await ctx.db.patch(job._id, {
					queuedAt: now,
					nextAttemptAt: now,
					attempts: 0,
					rejections: 0,
				});
			} else {
				await dropJob(ctx, job);
			}
		}
		if (send) {
			await ctx.scheduler.runAfter(0, internal.curiusWorker.drain, { userId });
		}
	},
});

// ─── Friends on Curius ──────────────────────────────

const friendItem = v.object({
	kind: v.union(v.literal("highlight"), v.literal("bookmark")),
	externalId: v.string(),
	url: v.string(),
	title: v.optional(v.string()),
	text: v.optional(v.string()),
	contextBefore: v.optional(v.string()),
	authorId: v.string(),
	authorHandle: v.optional(v.string()),
	authorName: v.string(),
	createdAt: v.number(),
});
const followedPerson = v.object({
	id: v.string(),
	name: v.string(),
	handle: v.string(),
});

/** Most of the followed people's highlights returned for a bucket. */
const MAX_PER_BUCKET = 500;

/**
 * As kept in `curiusActivityCache`, ready to be matched to a page. Caches from
 * before that have no hashes until their next refresh.
 */
type StoredFriendItem = Infer<typeof friendItem> & { urlHash?: string };

function findCached(
	ctx: QueryCtx,
	userId: Id<"users">,
	kind: "feed" | "following"
) {
	return ctx.db
		.query("curiusActivityCache")
		.withIndex("by_userId_kind", (q) => q.eq("userId", userId).eq("kind", kind))
		.first();
}

/** Replace a user's copy of whom they follow on Curius and what those saved. */
export const storeFriends = internalMutation({
	args: {
		userId: v.id("users"),
		items: v.array(friendItem),
		people: v.array(followedPerson),
	},
	handler: async (ctx, { userId, items, people }) => {
		// They may have disconnected while this was being read.
		if (!(await findConnection(ctx, userId))) return;
		const now = Date.now();
		const readable = items
			.filter((i) => i.url.length <= LIMITS.url && safeProfileUrl(i.url))
			.toSorted((a, b) => b.createdAt - a.createdAt);
		const payloads = {
			feed: await Promise.all(
				readable.map(async (i): Promise<StoredFriendItem> => ({
					...i,
					urlHash: await hashPage(i.url),
					url: normalizeUrl(i.url),
					title: truncate(i.title, LIMITS.title),
					text: truncate(i.text, 2000),
					contextBefore: truncate(i.contextBefore, LIMITS.selectorContext),
					authorName: i.authorName.slice(0, MAX_LABEL),
					createdAt: importedDate(i.createdAt, now),
				}))
			),
			following: people
				.slice(0, 2000)
				.map((p) => ({ ...p, name: p.name.slice(0, MAX_LABEL) })),
		};
		for (const kind of ["feed", "following"] as const) {
			const row = await findCached(ctx, userId, kind);
			const fields = { payload: payloads[kind], fetchedAt: now };
			if (row) await ctx.db.patch(row._id, fields);
			else {
				await ctx.db.insert("curiusActivityCache", { userId, kind, ...fields });
			}
		}
	},
});

/**
 * Ask for friends' latest saves. Call it when a surface that shows them opens;
 * it does nothing if the copy is recent.
 */
export const refreshFriends = mutation({
	args: {},
	handler: async (ctx) => {
		const { userId } = await requireAuth(ctx);
		const row = await findConnection(ctx, userId);
		if (!row) return;
		const now = Date.now();
		const isStale = now - (row.feedRequestedAt ?? 0) > FRIENDS_STALE_MS;
		const { reads } = await getControlFor(ctx, userId);
		if (!isStale || reads === "paused" || (await isBlocked(ctx, row))) {
			// Recorded to know who is active, for which once an hour is enough.
			if (now - (row.feedSeenAt ?? 0) > 60 * MINUTE) {
				await ctx.db.patch(row._id, { feedSeenAt: now });
			}
			return;
		}
		await ctx.db.patch(row._id, { feedSeenAt: now, feedRequestedAt: now });
		await ctx.scheduler.runAfter(0, internal.curiusWorker.refreshFriends, {
			userId,
		});
	},
});

/** What the people the user follows on Curius saved lately. */
export const friendFeed = query({
	args: {},
	handler: async (ctx) => {
		const auth = await getAuthenticatedUser(ctx);
		const row = auth && (await findCached(ctx, auth.userId, "feed"));
		return {
			items: (row?.payload ?? []) as Infer<typeof friendItem>[],
			fetchedAt: row?.fetchedAt ?? null,
		};
	},
});

/**
 * The same people's recent highlights on one page. Matched against the copy
 * Gloss already has, so Curius never learns what someone is reading.
 */
export const pageHighlights = query({
	args: { urlHashPrefix: v.string() },
	handler: async (ctx, args) => {
		const prefix = parseBucket(args.urlHashPrefix);
		const auth = await getAuthenticatedUser(ctx);
		const row = auth && (await findCached(ctx, auth.userId, "feed"));
		const items = (row?.payload ?? []) as StoredFriendItem[];
		const found = items.flatMap((item) =>
			item.urlHash?.startsWith(prefix) && item.text
				? [
						{
							urlHash: item.urlHash,
							externalId: item.externalId,
							text: item.text,
							contextBefore: item.contextBefore,
							author: {
								id: item.authorId,
								name: item.authorName,
								handle: item.authorHandle,
							},
						},
					]
				: []
		);
		return {
			items: found.slice(0, MAX_PER_BUCKET),
			truncated: found.length > MAX_PER_BUCKET,
		};
	},
});

/** The Gloss user behind a Curius account, if the viewer may know them. */
async function findGlossUser(
	ctx: QueryCtx,
	viewerId: Id<"users">,
	curiusUserId: string
) {
	const ownerId = await findCuriusOwner(ctx, curiusUserId);
	const user = ownerId && (await ctx.db.get(ownerId));
	if (!user || user.banned || user._id === viewerId) return null;
	if ((await canViewProfile(ctx, viewerId, user)) === "none") return null;
	return publicUser(user);
}

/** Whom the user follows on Curius. Null until that has been read. */
export const following = query({
	args: {},
	handler: async (ctx) => {
		const auth = await getAuthenticatedUser(ctx);
		const row = auth && (await findCached(ctx, auth.userId, "following"));
		if (!row) return null;
		const people = row.payload as Infer<typeof followedPerson>[];
		return {
			people: await Promise.all(
				people.map(async (person) => ({
					...person,
					glossUser: await findGlossUser(ctx, auth.userId, person.id),
				}))
			),
		};
	},
});

/**
 * Note that a Curius person is a given Gloss user, for the caller's own view.
 * The other user isn't told, and nothing about them is unlocked. A null
 * `userId` removes the note.
 */
export const linkPerson = mutation({
	args: {
		curiusPersonId: v.string(),
		userId: v.union(v.id("users"), v.null()),
	},
	handler: async (ctx, args) => {
		const { userId: ownerId } = await requireConnection(ctx);
		const curiusPersonId = args.curiusPersonId.slice(0, MAX_LABEL);
		if (args.userId) {
			// The same answer whether they're hidden or don't exist.
			const target = await ctx.db.get(args.userId);
			if (!target || (await canViewProfile(ctx, ownerId, target)) === "none") {
				throw new ConvexError("User not found");
			}
		}
		const existing = await ctx.db
			.query("curiusPersonLinks")
			.withIndex("by_ownerId_curiusPersonId", (q) =>
				q.eq("ownerId", ownerId).eq("curiusPersonId", curiusPersonId)
			)
			.first();
		if (existing) await ctx.db.delete(existing._id);
		if (args.userId) {
			await ctx.db.insert("curiusPersonLinks", {
				ownerId,
				curiusPersonId,
				userId: args.userId,
			});
		}
	},
});

/** The caller's own notes of who is who. */
export const personLinks = query({
	args: {},
	handler: async (ctx) => {
		const auth = await getAuthenticatedUser(ctx);
		if (!auth) return [];
		const links = await ctx.db
			.query("curiusPersonLinks")
			.withIndex("by_ownerId_curiusPersonId", (q) =>
				q.eq("ownerId", auth.userId)
			)
			.take(1000);
		return links.map(({ curiusPersonId, userId }) => ({
			curiusPersonId,
			userId,
		}));
	},
});

/** Delete friends' saves that haven't been refreshed for long. Runs daily. */
export const deleteStaleFriends = internalMutation({
	args: {},
	handler: async (ctx) => {
		const stale = await ctx.db
			.query("curiusActivityCache")
			.withIndex("by_fetchedAt", (q) =>
				q.lt("fetchedAt", Date.now() - FRIENDS_TTL_MS)
			)
			.take(500);
		for (const row of stale) await ctx.db.delete(row._id);
	},
});
