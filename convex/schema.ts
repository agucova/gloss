import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

import {
	curiusTroubleValidator,
	missingItemValidator,
	selectorValidator,
	visibilityValidator,
} from "./lib/validators";

// Enum-like validators (replacing PostgreSQL pgEnum)
export const visibility = v.union(
	v.literal("private"),
	v.literal("friends"),
	v.literal("public")
);
export const friendshipStatus = v.union(
	v.literal("pending"),
	v.literal("accepted"),
	v.literal("rejected")
);
export const highlightDisplayFilter = v.union(
	v.literal("anyone"),
	v.literal("friends"),
	v.literal("me")
);
export const commentDisplayMode = v.union(
	v.literal("expanded"),
	v.literal("collapsed")
);
export const themePreference = v.union(
	v.literal("light"),
	v.literal("dark"),
	v.literal("system")
);
export const apiKeyScope = v.union(v.literal("read"), v.literal("write"));

export default defineSchema({
	// ──────────────────────────────────────────────
	// Users
	// Better-Auth manages core auth tables (sessions, accounts, verifications, passkeys)
	// via the component. We define the user table with our extended profile fields.
	// ──────────────────────────────────────────────
	users: defineTable({
		// Link back to the Better-Auth component user row. Set by the onCreate
		// trigger in convex/auth.ts. This is how queries identify the current
		// caller: identity.subject == authId.
		authId: v.string(),
		// Better-Auth core fields (mirrored from the component on create/update)
		name: v.string(),
		email: v.string(),
		emailVerified: v.boolean(),
		image: v.optional(v.string()),
		// Profile fields
		username: v.optional(v.string()),
		bio: v.optional(v.string()),
		website: v.optional(v.string()),
		twitterHandle: v.optional(v.string()),
		githubHandle: v.optional(v.string()),
		// Privacy settings (who can see MY stuff)
		profileVisibility: v.optional(
			v.union(v.literal("private"), v.literal("friends"), v.literal("public"))
		),
		// The one-time "also on your Curius" message was shown.
		curiusFirstSendShown: v.optional(v.boolean()),
		highlightsVisibility: v.optional(
			v.union(v.literal("private"), v.literal("friends"), v.literal("public"))
		),
		bookmarksVisibility: v.optional(
			v.union(v.literal("private"), v.literal("friends"), v.literal("public"))
		),
		// What `bookmarksVisibility` was when it was first changed. Bookmarks
		// without an audience of their own keep it (convex/lib/audience.ts).
		olderBookmarksVisibility: v.optional(visibilityValidator),
		// `migrations.narrowSignupDefault` changed `bookmarksVisibility`, and the
		// user hasn't chosen since. Lets that be undone for exactly these.
		signupDefaultNarrowed: v.optional(v.boolean()),
		// A change of audience for saved pages under way
		// (convex/lib/audienceChange.ts).
		audienceChange: v.optional(
			v.object({
				// Audiences still to go through, and where in the first one.
				from: v.array(visibilityValidator),
				to: visibilityValidator,
				stored: v.optional(v.boolean()),
				cursor: v.union(v.string(), v.null()),
				startedAt: v.number(),
				stepAt: v.number(),
			})
		),
		// Display preferences (what I see when browsing)
		highlightDisplayFilter: v.optional(
			v.union(v.literal("anyone"), v.literal("friends"), v.literal("me"))
		),
		commentDisplayMode: v.optional(
			v.union(v.literal("expanded"), v.literal("collapsed"))
		),
		themePreference: v.optional(
			v.union(v.literal("light"), v.literal("dark"), v.literal("system"))
		),
		// Admin fields
		role: v.optional(v.string()),
		banned: v.optional(v.boolean()),
		banReason: v.optional(v.string()),
		banExpires: v.optional(v.float64()),
		// Timestamps (updatedAt tracked explicitly; _creationTime is automatic)
		updatedAt: v.optional(v.float64()),
	})
		.index("by_username", ["username"])
		.index("by_email", ["email"])
		.index("by_authId", ["authId"])
		.index("by_banned", ["banned"])
		// Powers people search. Text search matches the last word as a prefix.
		.searchIndex("search_name", { searchField: "name" }),

	// Running totals per user, maintained by convex/lib/stats.ts.
	userStats: defineTable({
		userId: v.id("users"),
		private: v.number(),
		friends: v.number(),
		public: v.number(),
		bookmarks: v.number(),
		// The same bookmarks by audience, but for rows that have none yet.
		bookmarksPrivate: v.optional(v.number()),
		bookmarksFriends: v.optional(v.number()),
		bookmarksPublic: v.optional(v.number()),
		// Imported and untouched since: what undoing the import would remove.
		importedPages: v.optional(v.number()),
		importedHighlights: v.optional(v.number()),
	}).index("by_userId", ["userId"]),

	// ──────────────────────────────────────────────
	// Highlights
	// Text highlights on web pages with anchoring selector and visibility control
	// ──────────────────────────────────────────────
	highlights: defineTable({
		userId: v.id("users"),
		url: v.string(),
		urlHash: v.string(),
		// W3C Web Annotation selector (RangeSelector, TextPositionSelector, TextQuoteSelector)
		selector: selectorValidator,
		// Denormalized highlighted text for display/search
		text: v.string(),
		// The page's title. Older rows lack it; see `pageTitle`.
		title: v.optional(v.string()),
		visibility: v.union(
			v.literal("private"),
			v.literal("friends"),
			v.literal("public")
		),
		// Denormalized content for FTS
		searchContent: v.optional(v.string()),
		// Import tracking for Curius migration
		importSource: v.optional(v.string()),
		externalId: v.optional(v.string()),
		importedAt: v.optional(v.float64()),
		// The user asked for this one to go to Curius too, and it was eligible
		// (convex/lib/curiusSync.ts).
		toCurius: v.optional(v.boolean()),
		curiusLinkId: v.optional(v.string()),
		curiusHighlightId: v.optional(v.string()),
		// Who first put it on Curius. Gloss may only remove its own there.
		curiusOrigin: v.optional(v.union(v.literal("gloss"), v.literal("curius"))),
		// The Curius account Gloss put it on; another one can't remove it.
		curiusAccount: v.optional(v.string()),
		// When the user made the highlight; for imports, the original date.
		// Lists and feeds sort by it. Always written, optional only for rows
		// older than the field (see convex/migrations.ts).
		savedAt: v.optional(v.float64()),
		updatedAt: v.optional(v.float64()),
	})
		.index("by_userId", ["userId"])
		.index("by_userId_curiusHighlightId", ["userId", "curiusHighlightId"])
		.index("by_userId_savedAt", ["userId", "savedAt"])
		.index("by_userId_visibility_savedAt", ["userId", "visibility", "savedAt"])
		.index("by_urlHash_visibility", ["urlHash", "visibility"])
		.index("by_visibility_urlHash", ["visibility", "urlHash"])
		.index("by_urlHash", ["urlHash"])
		.index("by_userId_urlHash", ["userId", "urlHash"])
		.index("by_visibility", ["visibility"])
		// Dedup key for the Curius importer. `userId` leads so a lookup only
		// ever matches the importing user's own rows: two Gloss accounts that
		// pull from the same Curius library each keep their own copy of a
		// highlight instead of one silently patching the other's.
		.index("by_userId_importSource_externalId", [
			"userId",
			"importSource",
			"externalId",
		])
		.searchIndex("search_content", {
			searchField: "searchContent",
			filterFields: ["userId", "visibility", "urlHash"],
		}),

	// ──────────────────────────────────────────────
	// Bookmarks
	// Saved URLs with metadata for rich link previews
	// ──────────────────────────────────────────────
	bookmarks: defineTable({
		userId: v.id("users"),
		url: v.string(),
		urlHash: v.string(),
		title: v.optional(v.string()),
		description: v.optional(v.string()),
		// Always written when saving, even if it equals the owner's setting.
		// Optional only for rows older than the field, until
		// `migrations.backfillBookmarkAudience` has run (convex/lib/audience.ts).
		visibility: v.optional(visibilityValidator),
		// When the user last chose it for this page in particular.
		audienceSetAt: v.optional(v.number()),
		// Saved in passing, and so far only for its owner: `visibility` is
		// "private", and becomes this at `until` (convex/lib/holds.ts). Never
		// shown to anyone else.
		held: v.optional(
			v.object({
				visibility: visibilityValidator,
				until: v.number(),
				toCurius: v.optional(v.boolean()),
			})
		),
		// Metadata for rich link previews
		favicon: v.optional(v.string()),
		ogImage: v.optional(v.string()),
		ogDescription: v.optional(v.string()),
		siteName: v.optional(v.string()),
		// Denormalized content for FTS
		searchContent: v.optional(v.string()),
		// Same meaning as on `highlights`.
		savedAt: v.optional(v.float64()),
		// The user's own note, brought over from Curius. Only they ever get it,
		// and imports rely on that: notes come along even onto pages that more
		// people see than the import was meant for. If notes can ever be shared,
		// those already here must stay private.
		note: v.optional(v.string()),
		importSource: v.optional(v.string()),
		importedAt: v.optional(v.float64()),
		// Curius tags already brought over. Ones the user has removed since are
		// among them, and stay removed when importing again.
		importedTags: v.optional(v.array(v.string())),
		// Set by the user's own changes, which undoing an import respects.
		updatedAt: v.optional(v.float64()),
		// The user asked for this one to go to Curius too, and it was eligible
		// (convex/lib/curiusSync.ts).
		toCurius: v.optional(v.boolean()),
		curiusLinkId: v.optional(v.string()),
		// Who first put it on Curius. Gloss may only remove its own there.
		curiusOrigin: v.optional(v.union(v.literal("gloss"), v.literal("curius"))),
		// The Curius account Gloss put it on; another one can't remove it.
		curiusAccount: v.optional(v.string()),
	})
		.index("by_userId", ["userId"])
		.index("by_userId_savedAt", ["userId", "savedAt"])
		.index("by_userId_visibility_savedAt", ["userId", "visibility", "savedAt"])
		.index("by_userId_visibility_curiusLinkId", [
			"userId",
			"visibility",
			"curiusLinkId",
		])
		.index("by_userId_importSource", ["userId", "importSource"])
		.index("by_urlHash", ["urlHash"])
		.index("by_userId_urlHash", ["userId", "urlHash"])
		.searchIndex("search_content", {
			searchField: "searchContent",
			filterFields: ["userId", "visibility"],
		}),

	// Ids clients gave to what they created, so that a repeated request finds
	// the first one's result (convex/lib/retries.ts). Kept for 30 days, also
	// after the item is deleted.
	clientCreates: defineTable({
		userId: v.id("users"),
		table: v.union(
			v.literal("highlights"),
			v.literal("comments"),
			v.literal("bookmarks")
		),
		clientId: v.string(),
		itemId: v.string(),
	}).index("by_userId_table_clientId", ["userId", "table", "clientId"]),

	// ──────────────────────────────────────────────
	// Comments (marginalia)
	// Threaded comments on highlights with soft delete and @mentions
	// ──────────────────────────────────────────────
	comments: defineTable({
		highlightId: v.id("highlights"),
		authorId: v.id("users"),
		// Parent comment ID for threading (absent = top-level)
		parentId: v.optional(v.id("comments")),
		// Markdown content
		content: v.string(),
		// Soft delete
		deletedAt: v.optional(v.float64()),
		// Denormalized content for FTS
		searchContent: v.optional(v.string()),
		updatedAt: v.optional(v.float64()),
		// When it was written, if that wasn't in Gloss.
		savedAt: v.optional(v.number()),
		// Set on comments brought over from Curius. The id also stays on
		// deleted ones, so importing again doesn't bring them back.
		importSource: v.optional(v.string()),
		externalId: v.optional(v.string()),
	})
		.index("by_highlightId", ["highlightId"])
		.index("by_authorId", ["authorId"])
		.index("by_parentId", ["parentId"])
		.index("by_authorId_externalId", ["authorId", "externalId"])
		.searchIndex("search_content", {
			searchField: "searchContent",
			filterFields: ["authorId"],
		}),

	// ──────────────────────────────────────────────
	// Comment mentions
	// Tracks @mentions in comments for notifications/filtering
	// ──────────────────────────────────────────────
	commentMentions: defineTable({
		commentId: v.id("comments"),
		mentionedUserId: v.id("users"),
	})
		.index("by_commentId", ["commentId"])
		.index("by_mentionedUserId", ["mentionedUserId"]),

	// New comments someone hasn't seen: a row goes once they answer in the
	// thread or mark it seen, and after 14 days (convex/lib/unread.ts).
	unreadComments: defineTable({
		userId: v.id("users"),
		commentId: v.id("comments"),
		highlightId: v.id("highlights"),
		kind: v.union(
			v.literal("mention"),
			v.literal("reply"),
			v.literal("comment")
		),
	})
		.index("by_userId", ["userId"])
		.index("by_userId_highlightId", ["userId", "highlightId"])
		.index("by_commentId", ["commentId"]),

	// ──────────────────────────────────────────────
	// Friendships
	// Directed friendship pairs with status tracking
	// ──────────────────────────────────────────────
	friendships: defineTable({
		requesterId: v.id("users"),
		addresseeId: v.id("users"),
		status: v.union(
			v.literal("pending"),
			v.literal("accepted"),
			v.literal("rejected")
		),
		updatedAt: v.optional(v.float64()),
	})
		.index("by_requesterId", ["requesterId"])
		.index("by_addresseeId", ["addresseeId"])
		.index("by_requesterId_status", ["requesterId", "status"])
		.index("by_addresseeId_status", ["addresseeId", "status"])
		.index("by_requester_addressee", ["requesterId", "addresseeId"]),

	// ──────────────────────────────────────────────
	// Tags
	// User-scoped tags for organizing bookmarks
	// System tags (favorites, to-read) are auto-created and protected
	// ──────────────────────────────────────────────
	tags: defineTable({
		userId: v.id("users"),
		name: v.string(),
		color: v.optional(v.string()),
		isSystem: v.boolean(),
	})
		.index("by_userId", ["userId"])
		.index("by_userId_name", ["userId", "name"])
		.index("by_userId_isSystem", ["userId", "isSystem"]),

	// Names of tags the user renamed, merged or removed, and what importing
	// from Curius uses instead. Without `to`, the tag is left out.
	tagAliases: defineTable({
		userId: v.id("users"),
		name: v.string(),
		to: v.optional(v.string()),
	}).index("by_userId_name", ["userId", "name"]),

	// What merging or removing tags changed, kept for an hour to undo it
	// (convex/lib/tagEdits.ts).
	tagUndos: defineTable({
		userId: v.id("users"),
		expiresAt: v.number(),
		tags: v.array(
			v.object({
				name: v.string(),
				color: v.optional(v.string()),
				bookmarkIds: v.array(v.id("bookmarks")),
			})
		),
		// The tag they were merged into, and the pages that got it that way.
		into: v.optional(
			v.object({ tagId: v.id("tags"), added: v.array(v.id("bookmarks")) })
		),
	})
		.index("by_userId", ["userId"])
		.index("by_expiresAt", ["expiresAt"]),

	// ──────────────────────────────────────────────
	// Bookmark tags (junction table)
	// Many-to-many linking bookmarks to tags
	// ──────────────────────────────────────────────
	bookmarkTags: defineTable({
		bookmarkId: v.id("bookmarks"),
		tagId: v.id("tags"),
	})
		.index("by_bookmarkId", ["bookmarkId"])
		.index("by_tagId", ["tagId"])
		.index("by_bookmark_tag", ["bookmarkId", "tagId"]),

	// ──────────────────────────────────────────────
	// API keys
	// For programmatic access (CLI, MCP server)
	// ──────────────────────────────────────────────
	apiKeys: defineTable({
		userId: v.id("users"),
		name: v.string(),
		keyHash: v.string(),
		keyPrefix: v.string(),
		scope: v.union(v.literal("read"), v.literal("write")),
		lastUsedAt: v.optional(v.float64()),
		expiresAt: v.optional(v.float64()),
		revoked: v.boolean(),
	})
		.index("by_userId", ["userId"])
		.index("by_keyHash", ["keyHash"]),

	// ──────────────────────────────────────────────
	// Curius integration
	// Legacy highlight import from Curius
	// ──────────────────────────────────────────────
	curiusCredentials: defineTable({
		userId: v.id("users"),
		// Left by an old integration. migrations.purgeCuriusTokens clears them.
		token: v.optional(v.string()),
		tokenExpiresAt: v.optional(v.float64()),
		curiusUserId: v.optional(v.string()),
		legacyUserId: v.optional(v.string()),
		curiusUsername: v.optional(v.string()),
		displayName: v.optional(v.string()),
		expectedLinks: v.optional(v.number()),
		dropped: v.optional(v.number()),
		// The user's answer to whether new saves go to Curius too. Absent means
		// they were never asked, which is not a yes.
		sendNewSaves: v.optional(v.boolean()),
		// Set once Curius confirmed whose account this is and the user agreed
		// to connect it. Rows without it come from the old integration.
		connectedAt: v.optional(v.number()),
		// The current run of failed requests, if any.
		trouble: v.optional(curiusTroubleValidator),
		// Curius turned a save away (403). Stands until writes are switched.
		refusedAt: v.optional(v.number()),
		// Sends since the last longer pause, to space them out.
		sendBurst: v.optional(v.object({ count: v.number(), lastAt: v.number() })),
		removalBurst: v.optional(
			v.object({ count: v.number(), lastAt: v.number() })
		),
		lastSentAt: v.optional(v.number()),
		brokeAt: v.optional(v.number()),
		// The import: who sees it, what didn't come over, and undoing it.
		importVisibility: v.optional(visibilityValidator),
		missing: v.optional(v.array(missingItemValidator)),
		undoing: v.optional(v.boolean()),
		// Where a running import has got to, so it can pick up again.
		importJob: v.optional(
			v.object({
				runId: v.string(),
				phase: v.union(
					v.literal("saved"),
					v.literal("toRead"),
					v.literal("index")
				),
				page: v.number(),
				// First link of the page before, to notice a page repeating.
				lastFirstId: v.optional(v.string()),
				attempts: v.number(),
			})
		),
		// When the user last looked at friends' Curius saves, and when Gloss
		// last asked for them.
		feedSeenAt: v.optional(v.number()),
		feedRequestedAt: v.optional(v.number()),
		lastVerifiedAt: v.optional(v.float64()),
		updatedAt: v.optional(v.float64()),
		lastImportStatus: v.optional(
			v.union(v.literal("running"), v.literal("completed"), v.literal("failed"))
		),
		lastImportStartedAt: v.optional(v.float64()),
		lastImportFinishedAt: v.optional(v.float64()),
		lastImportError: v.optional(v.string()),
		linksProcessed: v.optional(v.number()),
		highlightsImported: v.optional(v.number()),
	})
		.index("by_userId", ["userId"])
		.index("by_curiusUserId", ["curiusUserId"])
		.index("by_lastImportStatus", ["lastImportStatus", "updatedAt"])
		.index("by_feedSeenAt", ["feedSeenAt"])
		.index("by_brokeAt", ["brokeAt"]),

	// Curius sessions, sealed (lib/curiusSession.ts). Only curiusSessions.ts
	// reads the sealed part, and nothing of it may be returned to a client.
	curiusSessions: defineTable({
		userId: v.id("users"),
		sealed: v.object({
			keyVersion: v.string(),
			iv: v.bytes(),
			ciphertext: v.bytes(),
		}),
		// Present until the user confirms this is the account they meant.
		pending: v.optional(
			v.object({
				curiusUserId: v.string(),
				legacyUserId: v.optional(v.string()),
				handle: v.string(),
				name: v.string(),
				counts: v.object({
					pages: v.number(),
					toRead: v.number(),
					highlights: v.union(v.number(), v.null()),
				}),
				expiresAt: v.number(),
			})
		),
	}).index("by_userId", ["userId"]),

	// Saves and deletions waiting to be repeated on Curius. Always empty while
	// saving to Curius is unavailable.
	curiusOutbox: defineTable({
		userId: v.id("users"),
		kind: v.union(
			v.literal("saveBookmark"),
			v.literal("saveHighlight"),
			v.literal("deleteHighlight"),
			v.literal("deletePage")
		),
		// Fixed for the life of the job, so Curius can recognize a repeat.
		operationId: v.string(),
		// Jobs for the same page run one at a time, in order.
		urlHash: v.string(),
		bookmarkId: v.optional(v.id("bookmarks")),
		highlightId: v.optional(v.id("highlights")),
		// What to delete there.
		curiusId: v.optional(v.string()),
		// Where that is, as the highlight itself may be gone from Gloss.
		url: v.optional(v.string()),
		attempts: v.number(),
		// Attempts that failed in a way that casts doubt on the job itself.
		rejections: v.number(),
		queuedAt: v.number(),
		nextAttemptAt: v.number(),
		leaseToken: v.optional(v.string()),
		leaseExpiresAt: v.optional(v.number()),
	})
		.index("by_userId", ["userId"])
		.index("by_userId_kind", ["userId", "kind"])
		.index("by_nextAttemptAt", ["nextAttemptAt"])
		.index("by_bookmarkId", ["bookmarkId"])
		.index("by_highlightId", ["highlightId"]),

	// Pages in a user's Curius account that Gloss put there, which it may
	// therefore delete (convex/lib/curiusPages.ts).
	curiusPages: defineTable({
		userId: v.id("users"),
		urlHash: v.string(),
		url: v.string(),
		curiusAccount: v.string(),
		savedAt: v.number(),
	}).index("by_userId_urlHash", ["userId", "urlHash"]),

	// One row: deployment-wide Curius switches. See curiusOutbox.control.
	curiusControl: defineTable({
		writes: v.union(
			v.literal("unavailable"),
			v.literal("paused"),
			v.literal("on")
		),
		writesChangedAt: v.number(),
		reads: v.union(v.literal("paused"), v.literal("on")),
		readsChangedAt: v.number(),
	}),

	// Development only: what Curius would answer for a test user, and what was
	// asked of it (convex/curiusFake.ts). Ignored without ALLOW_DEV_MINT.
	curiusFakes: defineTable({
		userId: v.id("users"),
		savingToCurius: v.optional(v.union(v.boolean(), v.literal("paused"))),
		timings: v.optional(v.record(v.string(), v.number())),
		account: v.optional(v.any()),
		library: v.optional(v.any()),
		knownPages: v.optional(v.any()),
		friendHighlights: v.optional(v.any()),
		following: v.optional(v.any()),
		failWith: v.optional(v.number()),
		failWritesWith: v.optional(v.number()),
		requests: v.array(v.any()),
	}).index("by_userId", ["userId"]),

	// A user's private note of which Curius person is which Gloss user. Never
	// shown to anyone else, and proof of nothing.
	curiusPersonLinks: defineTable({
		ownerId: v.id("users"),
		curiusPersonId: v.string(),
		userId: v.id("users"),
	})
		.index("by_ownerId_curiusPersonId", ["ownerId", "curiusPersonId"])
		.index("by_userId", ["userId"]),

	// Unused since Curius identities stopped being verifiable. Emptied by
	// migrations.purgeCuriusTokens; droppable once that has run everywhere.
	curiusUserMappings: defineTable({
		curiusUserId: v.string(),
		curiusUsername: v.string(),
		glossUserId: v.optional(v.id("users")),
		firstName: v.string(),
		lastName: v.string(),
		updatedAt: v.optional(v.float64()),
	})
		.index("by_curiusUserId", ["curiusUserId"])
		.index("by_glossUserId", ["glossUserId"]),

	// Each user's own snapshot of their Curius friends' activity, pushed by
	// their extension. "highlights" and "bookmarks" are kinds from the old
	// server-side cache.
	curiusActivityCache: defineTable({
		userId: v.id("users"),
		kind: v.union(
			v.literal("feed"),
			v.literal("following"),
			v.literal("highlights"),
			v.literal("bookmarks")
		),
		payload: v.any(),
		fetchedAt: v.float64(),
	})
		.index("by_userId_kind", ["userId", "kind"])
		.index("by_fetchedAt", ["fetchedAt"]),

	// ──────────────────────────────────────────────
	// CLI auth pending (for OAuth + PKCE flow)
	// Temporary table for in-flight CLI auth sessions
	// ──────────────────────────────────────────────
	cliAuthPending: defineTable({
		codeChallenge: v.string(),
		redirectUri: v.string(),
		state: v.string(),
		authCode: v.optional(v.string()),
		userId: v.optional(v.id("users")),
		expiresAt: v.float64(),
	})
		.index("by_state", ["state"])
		.index("by_userId", ["userId"]),
});
