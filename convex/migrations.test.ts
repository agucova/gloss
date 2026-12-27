import { afterEach, describe, expect, it, vi } from "vitest";

import { api, internal } from "./_generated/api";
import { highlight, setup, signUp } from "./testkit.helpers";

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
