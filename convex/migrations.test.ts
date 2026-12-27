import { afterEach, describe, expect, it, vi } from "vitest";

import { api, internal } from "./_generated/api";
import {
	befriend,
	firstPage,
	highlight,
	setup,
	signUp,
	type T,
	type User,
} from "./testkit.helpers";

afterEach(() => vi.unstubAllEnvs());

describe("migrations", () => {
	it("bring data from before this release up to date", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		const { _id: highlightId } = await highlight(ada, "x", "public");
		await t.run(async (ctx) => {
			await ctx.db.patch(highlightId, { savedAt: undefined });
			await ctx.db.insert("comments", {
				highlightId,
				authorId: ada.id,
				content: "regrettable",
				searchContent: "regrettable",
				deletedAt: 1,
			});
			await ctx.db.insert("curiusCredentials", {
				userId: ada.id,
				token: "old token",
			});
			await ctx.db.insert("curiusUserMappings", {
				curiusUserId: "1",
				curiusUsername: "x",
				firstName: "X",
				lastName: "Y",
				glossUserId: ada.id,
			});
			for (const kind of ["highlights", "feed", "following"] as const) {
				await ctx.db.insert("curiusActivityCache", {
					userId: ada.id,
					kind,
					payload: [],
					fetchedAt: 1,
				});
			}
		});
		// Twice, since each has to be safe to repeat.
		for (let i = 0; i < 2; i++) {
			await t.mutation(internal.migrations.backfillSavedAt, {
				table: "highlights",
			});
			await t.mutation(internal.migrations.recountUsers, {});
			await t.mutation(internal.migrations.scrubDeletedComments, {});
			await t.mutation(internal.migrations.purgeCuriusTokens, {});
		}
		await t.run(async (ctx) => {
			const h = await ctx.db.get(highlightId);
			expect(h?.savedAt).toBe(h?._creationTime);
			expect(await ctx.db.query("userStats").collect()).toMatchObject([
				{ userId: ada.id, public: 1, bookmarks: 0 },
			]);
			const [comment] = await ctx.db.query("comments").collect();
			expect(JSON.stringify(comment)).not.toContain("regrettable");
			const [connection] = await ctx.db.query("curiusCredentials").collect();
			expect(connection?.token).toBeUndefined();
			expect(await ctx.db.query("curiusUserMappings").collect()).toEqual([]);
			const cached = await ctx.db.query("curiusActivityCache").collect();
			expect(cached.map((row) => row.kind)).toEqual(["feed", "following"]);
		});
		// An old connection is shown, but has to be made again to be used.
		expect(
			await ada.as.query(api.curius.getConnectionStatus, {})
		).toMatchObject({
			connected: true,
			sendNewSaves: null,
			sync: { state: "login" },
		});
	});
});

describe("narrowing the default stored at signup", () => {
	const run = (t: T, mode: "dryRun" | "apply" | "undo") =>
		t.mutation(internal.migrations.narrowSignupDefault, { mode });
	const settingOf = async (user: User) =>
		(await user.as.query(api.users.getSettings, {}))?.bookmarksVisibility;
	const users = (t: T) => t.run((ctx) => ctx.db.query("users").collect());

	it.each([false, true])(
		"changes no existing page for anyone (audiences written down first: %s)",
		async (backfilledFirst) => {
			const t = setup();
			const ada = await signUp(t, "ada", { bookmarksVisibility: "public" });
			const [bob, eve] = [await signUp(t, "bob"), await signUp(t, "eve")];
			await befriend(t, ada.id, bob.id);
			await t.run(async (ctx) => {
				for (const visibility of [
					undefined,
					"private",
					"friends",
					"public",
				] as const) {
					const url = `https://example.com/${visibility}`;
					await ctx.db.insert("bookmarks", {
						userId: ada.id,
						url,
						urlHash: url,
						title: `Old ${visibility}`,
						savedAt: 1,
						visibility,
					});
				}
			});
			await t.mutation(internal.migrations.recountUsers, {});
			const backfill = () =>
				t.mutation(internal.migrations.backfillBookmarkAudience, {});
			if (backfilledFirst) await backfill();

			const views = () =>
				Promise.all(
					[ada.as, bob.as, eve.as, t].map(async (viewer) => {
						const { page } = await viewer.query(api.users.getUserBookmarks, {
							userId: ada.id,
							paginationOpts: firstPage,
						});
						const profile = await viewer.query(api.users.getByUsername, {
							username: "ada",
						});
						return {
							pages: page.map((b) => [b.url, b.visibility]).toSorted(),
							bookmarkCount: profile?.bookmarkCount,
						};
					})
				);
			const before = await views();
			expect(before.map((view) => view.pages.length)).toEqual([4, 3, 2, 2]);

			await run(t, "apply");
			expect(await views()).toEqual(before);
			await backfill();
			expect(await views()).toEqual(before);

			expect(await settingOf(ada)).toBe("friends");
			const added = await ada.as.mutation(api.bookmarks.create, {
				url: "https://example.com/new",
			});
			expect(added.visibility).toBe("friends");
		}
	);

	it("leaves everyone alone who chose, or has another setting", async () => {
		const t = setup();
		const chose = await signUp(t, "chose", { bookmarksVisibility: "public" });
		await chose.as.mutation(api.users.updateSettings, {
			bookmarksVisibility: "public",
		});
		await signUp(t, "private", { bookmarksVisibility: "private" });
		await signUp(t, "friends", { bookmarksVisibility: "friends" });
		await signUp(t, "unset");
		const before = await users(t);
		expect(await run(t, "apply")).toEqual({
			accounts: 4,
			affected: 0,
			done: true,
		});
		expect(await users(t)).toEqual(before);
	});

	it("only counts in a dry run, and works through any number once", async () => {
		const t = setup();
		await t.run(async (ctx) => {
			for (let i = 0; i < 450; i++) {
				await ctx.db.insert("users", {
					authId: `a${i}`,
					name: "x",
					email: `${i}@example.com`,
					emailVerified: true,
					bookmarksVisibility: "public",
				});
			}
		});
		vi.useFakeTimers();
		const log = vi.spyOn(console, "log").mockImplementation(() => {});
		const finish = async (mode: "dryRun" | "apply" | "undo") => {
			await run(t, mode);
			await t.finishAllScheduledFunctions(vi.runAllTimers);
			return log.mock.lastCall?.[1];
		};
		try {
			const before = await users(t);
			expect(await finish("dryRun")).toEqual({ accounts: 450, affected: 450 });
			expect(await users(t)).toEqual(before);
			expect(await finish("apply")).toEqual({ accounts: 450, affected: 450 });
			expect(await finish("apply")).toEqual({ accounts: 450, affected: 0 });
			expect(await finish("undo")).toEqual({ accounts: 450, affected: 450 });
			expect(await users(t)).toEqual(before);
		} finally {
			vi.useRealTimers();
			log.mockRestore();
		}
	});

	it("is undone only for those who haven't chosen since", async () => {
		const t = setup();
		const [ada, bob, cat] = [
			await signUp(t, "ada", { bookmarksVisibility: "public" }),
			await signUp(t, "bob", { bookmarksVisibility: "public" }),
			await signUp(t, "cat", { bookmarksVisibility: "public" }),
		];
		await run(t, "apply");
		await bob.as.mutation(api.users.updateSettings, {
			bookmarksVisibility: "friends",
		});
		await cat.as.mutation(api.users.updateSettings, {
			bookmarksVisibility: "public",
		});
		// Whoever goes back to "public" is left alone from then on.
		expect(await run(t, "apply")).toMatchObject({ affected: 0 });
		expect(await run(t, "undo")).toMatchObject({ affected: 1 });
		expect(await Promise.all([ada, bob, cat].map(settingOf))).toEqual([
			"public",
			"friends",
			"public",
		]);
	});
});

describe("development endpoints", () => {
	it("don't exist where ALLOW_DEV_MINT is off", async () => {
		const t = setup();
		vi.stubEnv("SITE_URL", "http://localhost:3001");
		vi.stubEnv("ALLOW_DEV_MINT", "");
		await signUp(t, "ada", { email: "ada@gloss.test" });
		for (const name of [
			"create-user",
			"delete-user",
			"end-sessions",
			"curius",
		]) {
			const response = await t.fetch(`/api/_dev/${name}`, {
				method: "POST",
				body: JSON.stringify({ email: "ada@gloss.test", name: "Ada" }),
			});
			expect(response.status).toBe(404);
		}
		for (const run of [
			() =>
				t.mutation(internal.testing.deleteE2eUser, { email: "ada@gloss.test" }),
			() =>
				t.mutation(internal.testing.endSessions, { email: "ada@gloss.test" }),
			() =>
				t.mutation(internal.curiusFake.configure, { email: "ada@gloss.test" }),
		]) {
			await expect(run()).rejects.toThrow(/development|Disabled/);
		}
	});
});
