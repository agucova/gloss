import { describe, expect, it, vi } from "vitest";

import { api, internal } from "./_generated/api";
import { closeAccount } from "./lib/account";
import schema from "./schema";
import {
	befriend,
	firstPage,
	highlight,
	setup,
	signUp,
	type T,
} from "./testkit.helpers";

describe("usernames", () => {
	it.each(["ab", "a".repeat(21), "has space", "dots.no", "émile", "setup", ""])(
		"rejects %o on the server",
		async (username) => {
			const t = setup();
			const ada = await signUp(t, "ada");
			await expect(
				ada.as.mutation(api.users.setUsername, { username })
			).rejects.toThrow(/sername/);
			const check = await t.query(api.users.checkUsername, { username });
			expect(check.available).toBe(false);
			expect(check.reason).toBeTruthy();
		}
	);

	it("normalizes, and refuses a taken name", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		await signUp(t, "bob");
		await ada.as.mutation(api.users.setUsername, { username: " Ada_L " });
		expect((await ada.as.query(api.users.getMe, {}))?.username).toBe("ada_l");
		await expect(
			ada.as.mutation(api.users.setUsername, { username: "BOB" })
		).rejects.toThrow(/taken/);
	});
});

describe("limits", () => {
	it("rejects oversized or unsafe user input", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		const { _id: highlightId } = await highlight(ada, "ok", "public");
		const big = "x".repeat(30_000);
		const comment = (content: string) =>
			ada.as.mutation(api.comments.create, { highlightId, content });
		const profile = (fields: Record<string, string>) =>
			ada.as.mutation(api.users.updateProfile, fields);
		const attempts = [
			() => highlight(ada, big, "public"),
			() => highlight(ada, "x", "public", "javascript:alert(1)"),
			() => comment(big),
			() => comment("  "),
			() => profile({ bio: big }),
			() => profile({ name: " " }),
			() => profile({ image: "javascript:x" }),
			() => profile({ image: "http://example.com/a.png" }),
			() => ada.as.mutation(api.bookmarks.create, { url: "file:///etc/x" }),
			() =>
				ada.as.mutation(api.bookmarks.create, {
					url: "https://example.com",
					tags: [big],
				}),
		];
		for (const attempt of attempts) await expect(attempt()).rejects.toThrow();
	});

	it("cuts long page metadata and drops unsafe images", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		const saved = await ada.as.mutation(api.bookmarks.create, {
			url: "https://example.com",
			title: "t".repeat(5000),
			favicon: "javascript:alert(1)",
		});
		expect(saved.title).toHaveLength(1000);
		expect(saved.favicon).toBeUndefined();
	});
});

describe("profile privacy", () => {
	it.each([
		{ setting: "private" as const, friend: true, sees: false },
		{ setting: "friends" as const, friend: true, sees: true },
		{ setting: "friends" as const, friend: false, sees: false },
		{ setting: "public" as const, friend: false, sees: true },
	])(
		"$setting bookmarks, friend=$friend: visible=$sees",
		async ({ setting, friend, sees }) => {
			const t = setup();
			const ada = await signUp(t, "ada", { bookmarksVisibility: setting });
			const bob = await signUp(t, "bob");
			if (friend) await befriend(t, ada.id, bob.id);
			await ada.as.mutation(api.bookmarks.create, {
				url: "https://example.com",
				tags: ["health", "favorites"],
			});
			const profile = await bob.as.query(api.users.getByUsername, {
				username: "ada",
			});
			expect(profile?.canViewBookmarks).toBe(sees);
			expect(profile?.bookmarkCount).toBe(sees ? 1 : 0);
			const tags = await bob.as.query(api.users.getUserTags, {
				userId: ada.id,
			});
			// Never the system tag, whatever the setting.
			expect(tags.map((x) => x.name)).toEqual(sees ? ["health"] : []);
			const listed = await bob.as.query(api.users.getUserBookmarks, {
				userId: ada.id,
				paginationOpts: firstPage,
			});
			expect(listed.page).toHaveLength(sees ? 1 : 0);
			expect(JSON.stringify(listed)).not.toContain("favorites");
		}
	);

	it("fills pages with visible highlights only", async () => {
		const t = setup();
		const [ada, bob] = [await signUp(t, "ada"), await signUp(t, "bob")];
		await highlight(ada, "shown", "public");
		for (let i = 0; i < 5; i++) await highlight(ada, `no ${i}`, "private");
		const { page } = await bob.as.query(api.users.getUserHighlights, {
			userId: ada.id,
			paginationOpts: { numItems: 2, cursor: null },
		});
		expect(page.map((h) => h.text)).toEqual(["shown"]);
	});
});

describe("bookmarks", () => {
	it("keeps read-later when only the other tags are edited", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		const { _id: id } = await ada.as.mutation(api.bookmarks.create, {
			url: "https://example.com",
			tags: ["one", "to-read"],
		});
		const saved = await ada.as.mutation(api.bookmarks.update, {
			id,
			tags: ["two", "TWO "],
		});
		expect(saved.tags.map((x) => x.name).toSorted()).toEqual([
			"to-read",
			"two",
		]);
	});

	it("queues only to-read items for later", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		await ada.as.mutation(api.bookmarks.create, { url: "https://a.com" });
		const { _id: id } = await ada.as.mutation(api.bookmarks.create, {
			url: "https://b.com",
		});
		await ada.as.mutation(api.bookmarks.toggleReadLater, { id });
		const queue = await ada.as.query(api.bookmarks.listReadLater, {});
		expect(queue.total).toBe(1);
		expect(queue.items[0]?._id).toBe(id);
	});
});

describe("comments", () => {
	it("erases the text of a deleted comment", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		const own = await highlight(ada, "x", "public");
		const { _id: id } = await ada.as.mutation(api.comments.create, {
			highlightId: own._id,
			content: "regrettable",
		});
		await ada.as.mutation(api.comments.remove, { id });
		const stored = await t.run((ctx) => ctx.db.get(id));
		expect(stored?.deletedAt).toBeDefined();
		expect(JSON.stringify(stored)).not.toContain("regrettable");
		await expect(
			ada.as.mutation(api.comments.update, { id, content: "back again" })
		).rejects.toThrow(/not found/);
	});
});

/** Every row in every table, so a table added later is covered too. */
function everyRow(t: T) {
	return t.run(async (ctx) => {
		const tables = Object.keys(schema.tables) as (keyof typeof schema.tables)[];
		const rows = await Promise.all(
			tables.map((table) => ctx.db.query(table).collect())
		);
		return rows.flat();
	});
}

describe("account deletion and export", () => {
	async function populated(t: T) {
		const [ada, bob] = [await signUp(t, "ada"), await signUp(t, "bob")];
		await befriend(t, ada.id, bob.id);
		// More than one batch, so the purge has to reschedule itself.
		for (let i = 0; i < 60; i++) await highlight(ada, `mine ${i}`, "public");
		const theirs = await highlight(bob, "bob's words", "public");
		await ada.as.mutation(api.comments.create, {
			highlightId: theirs._id,
			content: "ada's comment",
			mentionedUserIds: [bob.id],
		});
		await ada.as.mutation(api.bookmarks.create, {
			url: "https://example.com",
			tags: ["t"],
		});
		await ada.as.mutation(api.apiKeys.create, { name: "k" });
		await t.run(async (ctx) => {
			const userId = ada.id;
			await ctx.db.insert("curiusCredentials", { userId, connectedAt: 1 });
			const bytes = new ArrayBuffer(8);
			await ctx.db.insert("curiusSessions", {
				userId,
				sealed: { keyVersion: "v1", iv: bytes, ciphertext: bytes },
			});
			await ctx.db.insert("curiusActivityCache", {
				userId,
				kind: "feed",
				payload: [],
				fetchedAt: 1,
			});
			await ctx.db.insert("curiusOutbox", {
				userId,
				kind: "deleteHighlight",
				operationId: "o",
				urlHash: "h",
				attempts: 0,
				rejections: 0,
				queuedAt: 1,
				nextAttemptAt: 1,
			});
			await ctx.db.insert("curiusPersonLinks", {
				curiusPersonId: "p",
				ownerId: userId,
				userId: bob.id,
			});
			await ctx.db.insert("curiusPersonLinks", {
				curiusPersonId: "p",
				ownerId: bob.id,
				userId,
			});
		});
		await t.run((ctx) =>
			ctx.db.insert("cliAuthPending", {
				codeChallenge: "c",
				redirectUri: "r",
				state: "s",
				userId: ada.id,
				expiresAt: 0,
			})
		);
		return { ada, bob };
	}

	it("removes every trace of the user and nothing of anyone else's", async () => {
		vi.useFakeTimers();
		try {
			const t = setup();
			const { ada, bob } = await populated(t);
			await t.run(async (ctx) => {
				const user = await ctx.db.get(ada.id);
				if (user) await closeAccount(ctx, user);
			});
			// Access ends with the first transaction, before the purge runs.
			expect(await ada.as.query(api.users.getMe, {})).toBeNull();
			expect((await bob.as.query(api.users.getMe, {}))?.friendCount).toBe(0);
			await t.run(async (ctx) => {
				expect(await ctx.db.query("curiusSessions").collect()).toEqual([]);
				expect(await ctx.db.query("curiusCredentials").collect()).toEqual([]);
			});

			await t.finishAllScheduledFunctions(vi.runAllTimers);
			const left = await everyRow(t);
			expect(JSON.stringify(left)).not.toContain(ada.id);
			expect(left.map((row) => row._id)).toContain(bob.id);
			expect(JSON.stringify(left)).toContain("bob's words");
		} finally {
			vi.useRealTimers();
		}
	});

	it("needs the right username", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		for (const confirmUsername of ["", "bob"]) {
			await expect(
				ada.as.mutation(api.users.deleteAccount, { confirmUsername })
			).rejects.toThrow(/match/);
		}
		expect(await ada.as.query(api.users.getMe, {})).not.toBeNull();
	});

	it("exports what the user owns and nobody else's writing", async () => {
		const t = setup();
		const { ada } = await populated(t);
		const text = await ada.as.action(api.users.exportData, {});
		const data = JSON.parse(text);
		expect(data.highlights).toHaveLength(60);
		expect(data.bookmarks).toMatchObject([{ tags: ["t"] }]);
		expect(data.comments).toMatchObject([{ content: "ada's comment" }]);
		expect(data.friends).toMatchObject([{ username: "bob" }]);
		expect(text).not.toMatch(/bob's words|bob@example\.com|keyHash|ciphertext/);
		await expect(t.action(api.users.exportData, {})).rejects.toThrow(
			/Authentication required/
		);
	});
});

describe("counts", () => {
	it("stay right through create, change, import and delete", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		await t.run((ctx) =>
			ctx.db.insert("userStats", {
				userId: ada.id,
				private: 0,
				friends: 0,
				public: 0,
				bookmarks: 0,
			})
		);
		const counts = async (viewer: Pick<typeof ada.as, "query">) => {
			const p = await viewer.query(api.users.getByUsername, {
				username: "ada",
			});
			return [p?.highlightCount, p?.bookmarkCount];
		};
		const { _id: id } = await highlight(ada, "one", "public");
		await highlight(ada, "two", "private");
		expect(await counts(ada.as)).toEqual([2, 0]);
		expect(await counts(t)).toEqual([1, 0]);

		await ada.as.mutation(api.highlights.update, { id, visibility: "private" });
		expect(await counts(t)).toEqual([0, 0]);

		const runId = "run";
		await t.run((ctx) =>
			ctx.db.insert("curiusCredentials", {
				userId: ada.id,
				connectedAt: 1,
				importJob: { runId, phase: "saved", page: 0, attempts: 0 },
			})
		);
		await t.mutation(internal.curiusImport.storeChunk, {
			userId: ada.id,
			runId,
			links: [{ url: "https://example.com/i", highlights: [] }],
		});
		await ada.as.mutation(api.highlights.remove, { id });
		expect(await counts(ada.as)).toEqual([1, 1]);
	});
});
