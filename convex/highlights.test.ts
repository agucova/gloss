import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";

import { api } from "./_generated/api";
import { hashUrl } from "./lib/url";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "./**/*.js", "!./**/*.test.ts"]);

function setupTest() {
	const t = convexTest(schema, modules);
	registerRateLimiter(t);
	return t;
}

// Minimal valid selector for tests that don't care about anchoring
// semantics — the schema now requires a populated `quote`.
const QUOTE_ONLY = {
	quote: {
		type: "TextQuoteSelector" as const,
		exact: "x",
		prefix: "",
		suffix: "",
	},
};

describe("highlights", () => {
	it("should create a highlight", async () => {
		const t = setupTest();
		const authId = "test_auth_user_1";
		const asUser = t.withIdentity({
			subject: authId,
			name: "Test User",
			email: "test@example.com",
		});

		// First create a user in the DB so auth lookup works
		await t.run(async (ctx) => {
			await ctx.db.insert("users", {
				authId,
				name: "Test User",
				email: "test@example.com",
				emailVerified: true,
				profileVisibility: "public",
				highlightsVisibility: "friends",
				bookmarksVisibility: "public",
				highlightDisplayFilter: "friends",
				commentDisplayMode: "collapsed",
			});
		});

		const highlight = await asUser.mutation(api.highlights.create, {
			url: "https://example.com/article",
			selector: {
				quote: {
					type: "TextQuoteSelector",
					exact: "test text",
					prefix: "",
					suffix: "",
				},
			},
			text: "test text",
			visibility: "public",
		});

		expect(highlight?._id).toBeDefined();
		expect(highlight?.user?.name).toBe("Test User");

		// Verify it's in the database
		const highlights = await t.run(async (ctx) => {
			return await ctx.db.query("highlights").collect();
		});

		expect(highlights).toHaveLength(1);
		expect(highlights[0]?.text).toBe("test text");
		expect(highlights[0]?.visibility).toBe("public");
	});

	it("should delete a highlight and cascade to comments", async () => {
		const t = setupTest();
		const authId = "test_auth_user_1";
		const asUser = t.withIdentity({
			subject: authId,
			name: "Test User",
			email: "test@example.com",
		});

		// Create user
		const userId = await t.run(async (ctx) => {
			return await ctx.db.insert("users", {
				authId,
				name: "Test User",
				email: "test@example.com",
				emailVerified: true,
			});
		});

		// Create highlight
		const highlight = await asUser.mutation(api.highlights.create, {
			url: "https://example.com/article",
			selector: QUOTE_ONLY,
			text: "some highlighted text",
		});

		// Create a comment on the highlight
		await t.run(async (ctx) => {
			await ctx.db.insert("comments", {
				highlightId: highlight._id,
				authorId: userId,
				content: "a comment",
				searchContent: "a comment",
			});
		});

		// Delete the highlight
		await asUser.mutation(api.highlights.remove, { id: highlight._id });

		// Verify both highlight and comment are gone
		const highlights = await t.run(async (ctx) =>
			ctx.db.query("highlights").collect()
		);
		const comments = await t.run(async (ctx) =>
			ctx.db.query("comments").collect()
		);

		expect(highlights).toHaveLength(0);
		expect(comments).toHaveLength(0);
	});

	describe("default visibility", () => {
		// The extension's CREATE_HIGHLIGHT path sends no visibility, so these
		// cases decide the audience for essentially every highlight made
		// while browsing.
		async function createWithPreference(
			preference: "private" | "friends" | "public" | undefined
		) {
			const t = setupTest();
			const authId = "test_auth_default_visibility";
			await t.run(async (ctx) => {
				await ctx.db.insert("users", {
					authId,
					name: "Test User",
					email: "test@example.com",
					emailVerified: true,
					highlightsVisibility: preference,
				});
			});

			const asUser = t.withIdentity({
				subject: authId,
				name: "Test User",
				email: "test@example.com",
			});
			await asUser.mutation(api.highlights.create, {
				url: "https://example.com/article",
				selector: QUOTE_ONLY,
				text: "some highlighted text",
			});

			const rows = await t.run(async (ctx) =>
				ctx.db.query("highlights").collect()
			);
			expect(rows).toHaveLength(1);
			return { t, asUser, row: rows[0] };
		}

		it("falls back to the user's 'private' preference", async () => {
			const { row } = await createWithPreference("private");
			expect(row?.visibility).toBe("private");
		});

		it("falls back to the user's 'public' preference", async () => {
			const { row } = await createWithPreference("public");
			expect(row?.visibility).toBe("public");
		});

		it("falls back to 'friends' when no preference is stored", async () => {
			const { row } = await createWithPreference(undefined);
			expect(row?.visibility).toBe("friends");
		});

		it("lets an explicit argument override the preference", async () => {
			const t = setupTest();
			const authId = "test_auth_explicit_visibility";
			await t.run(async (ctx) => {
				await ctx.db.insert("users", {
					authId,
					name: "Test User",
					email: "test@example.com",
					emailVerified: true,
					highlightsVisibility: "private",
				});
			});

			const asUser = t.withIdentity({
				subject: authId,
				name: "Test User",
				email: "test@example.com",
			});
			await asUser.mutation(api.highlights.create, {
				url: "https://example.com/article",
				selector: QUOTE_ONLY,
				text: "some highlighted text",
				visibility: "public",
			});

			const rows = await t.run(async (ctx) =>
				ctx.db.query("highlights").collect()
			);
			expect(rows[0]?.visibility).toBe("public");
		});
	});

	it("should filter highlights by visibility", async () => {
		const t = setupTest();

		// Create two users
		const authId1 = "test_auth_user_1";
		const authId2 = "test_auth_user_2";
		// user1 only needs to exist so the identity resolves; the highlights
		// under test all belong to user2.
		const userId2 = await t.run(async (ctx) => {
			await ctx.db.insert("users", {
				authId: authId1,
				name: "User 1",
				email: "user1@example.com",
				emailVerified: true,
				highlightDisplayFilter: "anyone",
			});
			return await ctx.db.insert("users", {
				authId: authId2,
				name: "User 2",
				email: "user2@example.com",
				emailVerified: true,
			});
		});

		// Create highlights: one public, one private
		const url = "https://example.com/";
		const urlHash = await hashUrl(url);
		await t.run(async (ctx) => {
			await ctx.db.insert("highlights", {
				userId: userId2,
				url,
				urlHash,
				selector: QUOTE_ONLY,
				text: "public highlight",
				visibility: "public",
				searchContent: "public highlight",
			});
			await ctx.db.insert("highlights", {
				userId: userId2,
				url,
				urlHash,
				selector: QUOTE_ONLY,
				text: "private highlight",
				visibility: "private",
				searchContent: "private highlight",
			});
		});

		// Query as user1 (not a friend) — should only see public
		const asUser1 = t.withIdentity({
			subject: authId1,
			name: "User 1",
			email: "user1@example.com",
		});
		const results = await asUser1.query(api.highlights.getByUrl, {
			url,
		});

		if (!Array.isArray(results)) throw new Error("Expected a list");
		const texts = results.map((h) => h.text);
		expect(texts).toContain("public highlight");
		expect(texts).not.toContain("private highlight");
	});
});
