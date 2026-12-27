import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Doc } from "./_generated/dataModel";

import { api, internal } from "./_generated/api";
import { hashPage } from "./lib/url";
import {
	befriend,
	connectCurius,
	curiusSession,
	firstPage,
	highlight,
	setup,
	signUp,
	signUpWithCurius,
	stubCuriusEnv,
	type T,
	type User,
} from "./testkit.helpers";

beforeEach(stubCuriusEnv);
afterEach(() => {
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

const outbox = (t: T) => t.run((ctx) => ctx.db.query("curiusOutbox").collect());
const highlights = (t: T) =>
	t.run((ctx) => ctx.db.query("highlights").collect());
const bookmarks = (t: T) => t.run((ctx) => ctx.db.query("bookmarks").collect());

/** Change queued jobs directly, to stand in for time passing. */
const changeJobs = (t: T, fields: Partial<Doc<"curiusOutbox">>) =>
	t.run(async (ctx) => {
		for (const job of await ctx.db.query("curiusOutbox").collect()) {
			await ctx.db.patch(job._id, fields);
		}
	});

async function statusOf(user: User) {
	const status = await user.as.query(api.curius.getConnectionStatus, {});
	if (!status.connected) throw new Error("Not connected");
	return status;
}

const imported = (user: User) =>
	vi.waitUntil(
		async () => (await statusOf(user)).lastImportStatus === "completed"
	);

type Settings = Parameters<typeof signUpWithCurius>[2];

/** Someone who saves to Curius as well. */
async function sender(t: T, settings: Settings = {}) {
	const ada = await signUpWithCurius(t, "ada", {
		savingToCurius: true,
		...settings,
	});
	await connectCurius(ada, { sendNewSaves: true });
	const drain = () => t.action(internal.curiusWorker.drain, { userId: ada.id });
	return { ...ada, drain };
}
const changeAll = async (user: User, to: "private" | "friends" | "public") => {
	const from = ["private" as const, "friends" as const, "public" as const];
	await user.as.mutation(api.bookmarks.changeAudience, { from, to });
	await vi.waitFor(async () => {
		const counts = await user.as.query(api.bookmarks.audienceCounts, {});
		if (counts?.changing) throw new Error("Not done yet");
	});
};

/** Highlight something and ask for it to go to Curius too. */
const share = (
	user: User,
	text: string,
	visibility: "friends" | "public",
	url?: string
) => highlight(user, text, visibility, url, { toCurius: true });

/** Keeps saves in the queue, so a test can look at them there. */
const waiting = { timings: { graceMs: 60_000 } };

describe("who a Curius account belongs to", () => {
	it("is one Gloss user at a time", async () => {
		const t = setup();
		const account = { id: "same", name: "Maya", handle: "maya" };
		const ada = await signUpWithCurius(t, "ada", { account });
		const bob = await signUpWithCurius(t, "bob", { account });
		// Both may be looking at the confirm screen at once.
		for (const { as } of [ada, bob]) {
			await as.action(api.curius.beginConnect, { session: curiusSession });
		}
		await ada.as.mutation(api.curius.confirmConnect, { visibility: "friends" });
		await expect(
			bob.as.mutation(api.curius.confirmConnect, { visibility: "friends" })
		).rejects.toThrow(/another Gloss account/);
		expect(
			await bob.as.action(api.curius.beginConnect, { session: curiusSession })
		).toEqual({ error: "taken" });
	});

	it("points out only verified people whose profile may be seen", async () => {
		const t = setup();
		const following = ["bob", "hidden", "claimed"].map((name) => ({
			id: `curius_${name}`,
			name,
			handle: name,
		}));
		const ada = await signUpWithCurius(t, "ada", { following });
		const bob = await signUpWithCurius(t, "bob");
		const hidden = await signUpWithCurius(t, "hidden");
		const claimed = await signUp(t, "claimed");
		await connectCurius(bob);
		await connectCurius(hidden);
		await t.run(async (ctx) => {
			await ctx.db.patch(hidden.id, { profileVisibility: "private" });
			// What the old integration left behind was never verified.
			await ctx.db.insert("curiusCredentials", {
				userId: claimed.id,
				curiusUserId: "curius_claimed",
			});
		});
		await connectCurius(ada);
		await t.action(internal.curiusWorker.refreshFriends, { userId: ada.id });
		const found = await ada.as.query(api.curius.following, {});
		expect(found?.people.map((p) => p.glossUser?._id ?? null)).toEqual([
			bob.id,
			null,
			null,
		]);
		await t.run(async (ctx) => {
			expect(await ctx.db.query("friendships").collect()).toEqual([]);
		});
		// Old connections have to log in, and go through the confirm screen.
		expect((await statusOf(claimed)).sync.state).toBe("login");
	});

	it("can be noted privately, until disconnecting", async () => {
		const t = setup();
		const ada = await signUpWithCurius(t, "ada");
		const bob = await signUpWithCurius(t, "bob");
		await connectCurius(ada);
		const link = { curiusPersonId: "p1", userId: bob.id };
		await ada.as.mutation(api.curius.linkPerson, link);
		expect(await ada.as.query(api.curius.personLinks, {})).toEqual([link]);
		expect(await bob.as.query(api.curius.personLinks, {})).toEqual([]);
		await ada.as.mutation(api.curius.disconnect, {});
		expect(await ada.as.query(api.curius.personLinks, {})).toEqual([]);
	});
});

describe("importing", () => {
	it("brings everything over once, with dates, flags and what's missing", async () => {
		const t = setup();
		const ada = await signUpWithCurius(t, "ada", {
			library: [
				...Array.from({ length: 35 }, (_, i) => ({
					url: `https://example.com/${i}`,
					highlights: [`words ${i}`],
					createdAt: "2021-01-01T00:00:00.000Z",
				})),
				{ url: "https://example.com/later", toRead: true, note: "a note" },
				{ url: "javascript:alert(1)" },
			],
		});
		const check = async () => {
			expect(await statusOf(ada)).toMatchObject({
				lastImportStatus: "completed",
				expectedLinks: 37,
				importedCounts: { pages: 36, highlights: 35 },
				missing: [{ url: "javascript:alert(1)", reason: "address" }],
			});
			expect(await bookmarks(t)).toHaveLength(36);
			expect(await highlights(t)).toHaveLength(35);
		};
		await connectCurius(ada, { visibility: "private" });
		await check();
		expect((await highlights(t))[0]).toMatchObject({
			visibility: "private",
			savedAt: Date.UTC(2021, 0, 1),
		});
		const later = await ada.as.query(api.bookmarks.listReadLater, {});
		expect(later.items).toMatchObject([{ note: "a note" }]);

		await ada.as.mutation(api.curius.importAgain, {});
		await imported(ada);
		await check();
	});

	it("resumes after an interruption", async () => {
		const t = setup();
		const ada = await signUpWithCurius(t, "ada");
		await connectCurius(ada);
		await t.run(async (ctx) => {
			const row = await ctx.db.query("curiusCredentials").first();
			if (!row) return;
			await ctx.db.patch(row._id, {
				lastImportStatus: "running",
				importJob: { runId: "r", phase: "toRead", page: 0, attempts: 0 },
				updatedAt: 1,
			});
		});
		expect((await statusOf(ada)).lastImportStatus).toBe("stalled");
		await t.mutation(internal.curiusWorker.sweep, {});
		await imported(ada);
	});

	it("recognizes what was already marked in Gloss", async () => {
		const t = setup();
		const url = "https://example.com/a";
		const ada = await signUpWithCurius(t, "ada", {
			library: [{ url, highlights: ["same words"] }],
		});
		await highlight(ada, "same words", "friends", url);
		await connectCurius(ada);
		expect(await highlights(t)).toMatchObject([{ curiusOrigin: "curius" }]);
	});

	it("can be undone, except for what the user made their own", async () => {
		const t = setup();
		const names = ["edited", "commented", "starred", "marked", "untouched"];
		const ada = await signUpWithCurius(t, "ada", {
			library: names.map((name) => ({
				url: `https://example.com/${name}`,
				highlights: [name],
			})),
		});
		await connectCurius(ada);
		const idOf = async (text: string) => {
			const found = (await highlights(t)).find((h) => h.text === text);
			if (!found) throw new Error(`No highlight ${text}`);
			return found._id;
		};
		await ada.as.mutation(api.highlights.update, {
			id: await idOf("edited"),
			visibility: "public",
		});
		await ada.as.mutation(api.comments.create, {
			highlightId: await idOf("commented"),
			content: "mine",
		});
		for (const { _id: id, url } of await bookmarks(t)) {
			if (url.endsWith("starred")) {
				await ada.as.mutation(api.bookmarks.toggleFavorite, { id });
			}
		}
		await highlight(ada, "new", "friends", "https://example.com/marked");

		expect((await statusOf(ada)).importedCounts).toEqual({
			pages: 1,
			highlights: 3,
		});
		await ada.as.mutation(api.curius.undoImport, {});
		await vi.waitUntil(async () => !(await statusOf(ada)).undoing);
		const texts = (await highlights(t)).map((h) => h.text);
		expect(texts.toSorted()).toEqual(["commented", "edited", "new"]);
		const pages = (await bookmarks(t)).map((b) => b.url.split("/").at(-1));
		expect(pages.toSorted()).toEqual([
			"commented",
			"edited",
			"marked",
			"starred",
		]);
		expect((await ada.fake()).writes).toEqual([]);
	});
});

describe("what an import reports", () => {
	it("lists pages whose highlights were empty or had comments", async () => {
		const t = setup();
		const ada = await signUpWithCurius(t, "ada", {
			library: [
				{ url: "https://a.example/", highlights: ["   "] },
				{ url: "https://b.example/", highlights: ["fine"], commented: [0] },
				{ url: "https://c.example/", tags: ["fine", ""] },
			],
		});
		await connectCurius(ada);
		const status = await ada.as.query(api.curius.getConnectionStatus, {});
		expect(status).toMatchObject({
			missing: expect.arrayContaining([
				{ url: "https://a.example/", reason: "empty" },
				{ url: "https://b.example/", reason: "comment" },
				{ url: "https://c.example/", reason: "tag" },
			]),
		});
		expect(await highlights(t)).toHaveLength(1);
	});

	it("doesn't bring back tags renamed, merged or removed since", async () => {
		const t = setup();
		const tags = ["Old", "Dupe", "Gone", "Kept"];
		const pageAt = (n: number) => ({ url: `https://example.com/${n}`, tags });
		const ada = await signUpWithCurius(t, "ada", { library: [pageAt(1)] });
		await connectCurius(ada);
		const tagsNow = async () =>
			Object.fromEntries(
				(await ada.as.query(api.bookmarks.listTags, {})).map((tag) => [
					tag.name,
					tag,
				])
			);
		const { old, dupe, gone, kept } = await tagsNow();
		if (!old || !dupe || !gone || !kept) throw new Error("Tags missing");
		await ada.as.mutation(api.tags.rename, { id: old._id, name: "new" });
		await ada.as.mutation(api.tags.merge, { from: [dupe._id], into: old._id });
		const { undoId } = await ada.as.mutation(api.tags.remove, { id: gone._id });
		// Imported before Gloss noted which tags it had brought.
		await t.run(async (ctx) => {
			for (const b of await ctx.db.query("bookmarks").collect()) {
				await ctx.db.patch(b._id, { importedTags: undefined });
			}
		});

		const importAgain = async (pages: number[]) => {
			await ada.fake({ library: pages.map(pageAt) });
			await ada.as.mutation(api.curius.importAgain, {});
			await vi.waitUntil(
				async () => (await statusOf(ada)).lastImportStatus === "completed"
			);
		};
		await importAgain([1, 2]);
		expect(await tagsNow()).toMatchObject({
			new: { bookmarkCount: 2 },
			kept: { bookmarkCount: 2 },
		});
		expect(Object.keys(await tagsNow())).toHaveLength(2);

		// Taking the removal back lets the name in again.
		await ada.as.mutation(api.tags.undo, { undoId });
		await importAgain([1, 2, 3]);
		expect(await tagsNow()).toMatchObject({
			new: { bookmarkCount: 3 },
			gone: { bookmarkCount: 2 },
		});
	});

	it("brings tags, also to pages imported without them", async () => {
		const t = setup();
		const url = "https://example.com/a";
		const page = { url, highlights: ["words"], favorite: true };
		const ada = await signUpWithCurius(t, "ada", { library: [page] });
		await connectCurius(ada);
		const tagsNow = async () =>
			(await ada.as.query(api.bookmarks.checkUrl, { url }))?.tags
				.map((tag) => tag.name)
				.toSorted();
		const importAgain = async (tags: string[]) => {
			await ada.fake({ library: [{ ...page, tags }] });
			await ada.as.mutation(api.curius.importAgain, {});
			await vi.waitUntil(
				async () => (await statusOf(ada)).lastImportStatus === "completed"
			);
		};
		const { _id: id } = (await bookmarks(t))[0] ?? {};
		if (!id) throw new Error("Nothing imported");
		// As an import that knew nothing of tags left it.
		await t.run((ctx) => ctx.db.patch(id, { importedTags: undefined }));

		await importAgain(["Design", "Long reads"]);
		expect(await tagsNow()).toEqual(["design", "favorites", "long reads"]);
		expect((await statusOf(ada)).missing).toEqual([]);

		// What the user changes in Gloss stays changed; new tags still arrive.
		await ada.as.mutation(api.bookmarks.toggleFavorite, { id });
		await ada.as.mutation(api.bookmarks.update, { id, tags: ["mine"] });
		await importAgain(["Design", "Long reads", "New"]);
		expect(await tagsNow()).toEqual(["mine", "new"]);
	});

	it("brings the user's own comments, once and dated", async () => {
		const t = setup();
		const url = "https://example.com/a";
		const own = [
			{ on: 0, text: "Why?", createdAt: "2024-03-01T00:00:00.000Z" },
			{
				on: 0,
				text: "Because @bob",
				createdAt: "2024-03-02T00:00:00.000Z",
				replyTo: 0,
			},
		];
		const ada = await signUpWithCurius(t, "ada", {
			library: [{ url, highlights: ["words"], comments: own, commented: [0] }],
		});
		const bob = await signUp(t, "bob");
		await befriend(t, ada.id, bob.id);
		await highlight(ada, "words", "friends", url);
		await connectCurius(ada);

		// The same words were marked in Gloss, so they land there.
		const [h] = await highlights(t);
		if (!h) throw new Error("No highlight");
		expect(await highlights(t)).toHaveLength(1);
		const seenBy = (user: User) =>
			user.as.query(api.comments.getForHighlight, { highlightId: h._id });
		const seen = await seenBy(bob);
		expect(seen).toMatchObject([
			{ content: "Why?", savedAt: Date.parse("2024-03-01") },
			{ content: "Because @bob", savedAt: Date.parse("2024-03-02") },
		]);
		expect(seen[1]?.parentId).toBe(seen[0]?._id);
		expect(seen.every((c) => c.author?._id === ada.id)).toBe(true);
		expect(JSON.stringify(seen)).not.toMatch(/curius|externalId/);
		// Someone else's stays behind, and the user is told.
		expect((await statusOf(ada)).missing).toEqual([{ url, reason: "comment" }]);
		const mentions = await t.run((ctx) =>
			ctx.db.query("commentMentions").collect()
		);
		expect(mentions).toEqual([]);

		// Everywhere a comment can turn up besides its thread.
		const urlHashPrefix = (await hashPage(url)).slice(0, 4);
		const elsewhere = async (user: User) => {
			const found = await user.as.query(api.search.search, { q: "Why" });
			const page = await user.as.query(api.highlights.getByUrl, {
				urlHashPrefix,
			});
			if (Array.isArray(page)) throw new Error("Expected a bucket");
			return [
				found.results.filter((r) => r.entityType === "comment").length,
				page.items.flatMap((item) => item.comments ?? []).length,
			];
		};
		expect(await elsewhere(bob)).toEqual([1, 2]);

		// Private again hides them, like any comment.
		await ada.as.mutation(api.highlights.update, {
			id: h._id,
			visibility: "private",
		});
		expect(await seenBy(bob)).toEqual([]);
		expect(await elsewhere(bob)).toEqual([0, 0]);
		expect(await elsewhere(ada)).toEqual([1, 2]);

		// Again: nothing twice, and nothing deleted comes back.
		const last = seen[1];
		if (last) await ada.as.mutation(api.comments.remove, { id: last._id });
		await ada.as.mutation(api.curius.importAgain, {});
		await vi.waitUntil(
			async () => (await statusOf(ada)).lastImportStatus === "completed"
		);
		expect((await seenBy(ada)).map((c) => c.content)).toEqual(["Why?"]);
	});

	it.each([
		["public", true],
		["friends", false],
		["private", false],
	] as const)(
		"adds to what is already %s in Gloss only if no more people see it",
		async (visibility, isWithheld) => {
			const t = setup();
			const url = "https://example.com/a";
			const page = {
				url,
				highlights: ["words"],
				tags: ["secret tag"],
				note: "secret note",
				favorite: true,
				toRead: true,
				comments: [{ on: 0, text: "secret comment" }],
			};
			const ada = await signUpWithCurius(t, "ada", { library: [page] });
			await ada.as.mutation(api.bookmarks.create, { url, visibility });
			await highlight(ada, "words", visibility, url);
			await connectCurius(ada, { visibility: "friends" });

			const stored = async () => {
				const [b] = await bookmarks(t);
				const [h] = await highlights(t);
				if (!b || !h) throw new Error("Something is missing");
				const tags = (await ada.as.query(api.bookmarks.checkUrl, { url }))
					?.tags;
				const comments = await ada.as.query(api.comments.getForHighlight, {
					highlightId: h._id,
				});
				return {
					audiences: [b.visibility, h.visibility],
					note: b.note,
					tags: tags?.map((tag) => tag.name),
					comments: comments.map((c) => c.content),
				};
			};
			const all = {
				audiences: [visibility, visibility],
				note: "secret note",
				tags: ["secret tag"],
				comments: ["secret comment"],
			};
			// The note is for its owner alone, so it always comes along.
			const none = { ...all, tags: [], comments: [] };
			expect(await stored()).toEqual(isWithheld ? none : all);
			expect((await statusOf(ada)).missing).toEqual(
				isWithheld ? [{ url, reason: "audience" }] : []
			);

			// Again, after the user opened it up: only what is new matters.
			const [b] = await bookmarks(t);
			const [h] = await highlights(t);
			if (!b || !h) throw new Error("Something is missing");
			const open = { visibility: "public" as const };
			await ada.as.mutation(api.bookmarks.update, { id: b._id, ...open });
			await ada.as.mutation(api.highlights.update, { id: h._id, ...open });
			await ada.as.mutation(api.curius.importAgain, {});
			await vi.waitUntil(
				async () => (await statusOf(ada)).lastImportStatus === "completed"
			);
			expect(await stored()).toEqual({
				...(isWithheld ? none : all),
				audiences: ["public", "public"],
			});
			expect((await statusOf(ada)).missing).toEqual(
				isWithheld ? [{ url, reason: "audience" }] : []
			);
		}
	);

	it("brings a note onto a public page, but never over the user's own", async () => {
		const t = setup();
		const library = ["a", "b"].map((name) => ({
			url: `https://example.com/${name}`,
			note: "from Curius",
		}));
		const ada = await signUpWithCurius(t, "ada", { library });
		const [a, b] = await Promise.all(
			library.map(({ url }) =>
				ada.as.mutation(api.bookmarks.create, { url, visibility: "public" })
			)
		);
		if (!a || !b) throw new Error("Not saved");
		await t.run((ctx) => ctx.db.patch(b._id, { note: "mine" }));
		await connectCurius(ada, { visibility: "private" });
		const notes = await t.run(async (ctx) => [
			(await ctx.db.get(a._id))?.note,
			(await ctx.db.get(b._id))?.note,
		]);
		expect(notes).toEqual(["from Curius", "mine"]);
		// Nothing was left out, so nothing is reported.
		expect((await statusOf(ada)).missing).toEqual([]);
	});

	it("undoes imported comments unless they matter to someone", async () => {
		const t = setup();
		const comments = [
			{ on: 0, text: "question" },
			{ on: 0, text: "answer", replyTo: 0 },
		];
		const ada = await signUpWithCurius(t, "ada", {
			library: ["plain", "edited", "answered"].map((name) => ({
				url: `https://example.com/${name}`,
				highlights: [name],
				comments,
			})),
		});
		const bob = await signUp(t, "bob");
		await befriend(t, ada.id, bob.id);
		await connectCurius(ada);
		const answerOn = async (name: string) => {
			const h = (await highlights(t)).find(({ text }) => text === name);
			if (!h) throw new Error(`No highlight ${name}`);
			const found = await ada.as.query(api.comments.getForHighlight, {
				highlightId: h._id,
			});
			const answer = found.find((c) => c.content === "answer");
			if (!answer) throw new Error("No answer");
			return answer;
		};
		await ada.as.mutation(api.comments.update, {
			id: (await answerOn("edited"))._id,
			content: "better answer",
		});
		const { _id: parentId, highlightId } = await answerOn("answered");
		await bob.as.mutation(api.comments.create, {
			highlightId,
			parentId,
			content: "thanks",
		});

		// What the user is told will go is what goes.
		expect((await statusOf(ada)).importedCounts).toEqual({
			pages: 1,
			highlights: 1,
		});
		await ada.as.mutation(api.curius.undoImport, {});
		await vi.waitUntil(async () => !(await statusOf(ada)).undoing);
		const kept = await t.run((ctx) => ctx.db.query("comments").collect());
		expect(kept.map((c) => c.content).toSorted()).toEqual([
			"answer",
			"better answer",
			"question",
			"question",
			"thanks",
		]);
		expect((await highlights(t)).map((h) => h.text).toSorted()).toEqual([
			"answered",
			"edited",
		]);
	});

	it("says how long to wait before importing yet again", async () => {
		const t = setup();
		const ada = await signUpWithCurius(t, "ada");
		await connectCurius(ada);
		const refused = async () => {
			for (let i = 0; i < 10; i++) {
				try {
					await ada.as.mutation(api.curius.importAgain, {});
				} catch (error) {
					const { data } = error as { data?: unknown };
					if (JSON.stringify(data)?.includes("RateLimited")) return data;
				}
				await t.run(async (ctx) => {
					const row = await ctx.db.query("curiusCredentials").first();
					if (row) {
						await ctx.db.patch(row._id, { lastImportStatus: "completed" });
					}
				});
			}
			return null;
		};
		expect(await refused()).toMatchObject({
			kind: "RateLimited",
			retryAfter: expect.any(Number),
		});
	});
});

describe("whether saves go to Curius", () => {
	it("waits until saving opens, and then until the user says yes", async () => {
		const t = setup();
		const ada = await signUpWithCurius(t, "ada", waiting);
		await connectCurius(ada, { sendNewSaves: true });
		expect(await statusOf(ada)).toMatchObject({
			savingToCurius: false,
			sendNewSaves: null,
		});
		await expect(
			ada.as.mutation(api.curius.setSendNewSaves, { on: true })
		).rejects.toThrow(/available/);
		await share(ada, "too early", "public");

		await ada.fake({ savingToCurius: true });
		expect((await statusOf(ada)).sendNewSaves).toBeNull();
		await share(ada, "not asked", "public");
		expect(await outbox(t)).toEqual([]);

		await ada.as.mutation(api.curius.setSendNewSaves, { on: true });
		await share(ada, "agreed", "public");
		expect(await outbox(t)).toHaveLength(1);
	});

	it("ignores test overrides outside development", async () => {
		const t = setup();
		const ada = await sender(t, waiting);
		vi.stubEnv("ALLOW_DEV_MINT", "false");
		expect((await statusOf(ada)).savingToCurius).toBe(false);
		await share(ada, "x", "public");
		expect(await outbox(t)).toEqual([]);
	});

	it("excludes private, Gloss-only, imported and read-later items", async () => {
		const t = setup();
		const ada = await sender(t, {
			...waiting,
			library: [{ url: "https://example.com/old", highlights: ["imported"] }],
		});
		const secret = await highlight(ada, "secret", "private");
		const { selector, url } = secret;
		const create = { url, selector, text: "x" };
		await ada.as.mutation(api.highlights.create, {
			...create,
			visibility: "friends",
			toCurius: false,
		});
		for (const { _id: id, importSource } of await highlights(t)) {
			if (importSource !== "curius") continue;
			await ada.as.mutation(api.highlights.update, { id, toCurius: true });
		}
		await ada.as.mutation(api.bookmarks.create, {
			url: "https://example.com/later",
			tags: ["to-read"],
			toCurius: true,
		});
		expect(await outbox(t)).toEqual([]);

		for (const call of [
			() =>
				ada.as.mutation(api.highlights.create, {
					...create,
					visibility: "private",
					toCurius: true,
				}),
			() =>
				ada.as.mutation(api.highlights.update, {
					id: secret._id,
					toCurius: true,
				}),
		]) {
			await expect(call()).rejects.toThrow(/private highlight/);
		}
	});

	it("is never assumed from a change that doesn't say so", async () => {
		const t = setup();
		const ada = await sender(t, waiting);
		const { as } = ada;
		const edit = (
			id: Doc<"highlights">["_id"],
			changes: { visibility?: "private" | "friends" | "public" }
		) => as.mutation(api.highlights.update, { id, ...changes });
		const flags = async () =>
			[...(await highlights(t)), ...(await bookmarks(t))].map(
				(item) => item.toCurius ?? false
			);

		// New items, whoever may see them.
		const hidden = await highlight(ada, "hidden", "private");
		const open = await highlight(ada, "open", "public");
		const page = await as.mutation(api.bookmarks.create, {
			url: "https://example.com/p",
		});
		// Every widening, and other edits.
		await edit(hidden._id, { visibility: "friends" });
		await edit(hidden._id, { visibility: "public" });
		await edit(open._id, {});
		await as.mutation(api.bookmarks.update, { id: page._id, title: "New" });
		await as.mutation(api.bookmarks.update, {
			id: page._id,
			visibility: "public",
		});
		await as.mutation(api.bookmarks.toggleFavorite, { id: page._id });
		expect(await outbox(t)).toEqual([]);
		expect(await flags()).toEqual([false, false, false]);

		// Something shared, made private, and opened up again.
		const shared = await share(ada, "shared", "public");
		await edit(shared._id, { visibility: "private" });
		await edit(shared._id, { visibility: "public" });
		expect(await outbox(t)).toEqual([]);

		// A save called off by turning sending off, then on again.
		const paused = await share(ada, "paused", "public");
		await as.mutation(api.curius.setSendNewSaves, { on: false });
		await as.mutation(api.curius.setSendNewSaves, { on: true });
		await edit(paused._id, { visibility: "friends" });
		expect(await outbox(t)).toEqual([]);

		// Asked for while sending was off.
		await as.mutation(api.curius.setSendNewSaves, { on: false });
		const early = await share(ada, "early", "public");
		await as.mutation(api.curius.setSendNewSaves, { on: true });
		await edit(early._id, { visibility: "friends" });
		expect(await outbox(t)).toEqual([]);
		expect(new Set(await flags())).toEqual(new Set([false]));
	});

	it("is given up for good when a page is put aside to read later", async () => {
		const t = setup();
		const ada = await sender(t, waiting);
		const { as } = ada;
		const create = (path: string, tags?: string[]) =>
			as.mutation(api.bookmarks.create, {
				url: `https://example.com/${path}`,
				tags,
				toCurius: true,
			});
		const one = await create("tagged at once", ["To-Read "]);
		const two = await create("toggled");
		const three = await create("tagged later");
		expect(await outbox(t)).toHaveLength(2);
		await as.mutation(api.bookmarks.toggleReadLater, { id: two._id });
		await as.mutation(api.bookmarks.update, {
			id: three._id,
			tags: ["to-read"],
		});
		expect(await outbox(t)).toEqual([]);
		for (const { _id: id } of [one, two, three]) {
			// Read now, and edited.
			await as.mutation(api.bookmarks.toggleReadLater, { id });
			await as.mutation(api.bookmarks.update, { id, title: "Done" });
		}
		expect(await outbox(t)).toEqual([]);
		expect((await bookmarks(t)).some((b) => b.toCurius)).toBe(false);
	});

	it("follows a page's own audience", async () => {
		const t = setup();
		const ada = await sender(t, waiting);
		const url = "https://example.com/p";
		await expect(
			ada.as.mutation(api.bookmarks.create, {
				url,
				visibility: "private",
				toCurius: true,
			})
		).rejects.toThrow(/Private bookmarks/);
		const { _id: id } = await ada.as.mutation(api.bookmarks.create, {
			url,
			toCurius: true,
		});
		expect(await outbox(t)).toHaveLength(1);
		await ada.as.mutation(api.bookmarks.update, { id, visibility: "private" });
		expect(await outbox(t)).toEqual([]);
	});

	it("isn't set off by changing who sees saved pages", async () => {
		const t = setup();
		const ada = await sender(t, waiting);
		const save = (url: string, toCurius: boolean) =>
			ada.as.mutation(api.bookmarks.create, { url, toCurius });
		await save("https://a.example", false);
		await changeAll(ada, "friends");
		await ada.as.mutation(api.users.updateSettings, {
			bookmarksVisibility: "friends",
		});
		expect(await outbox(t)).toEqual([]);

		// One already waiting is called off by hiding it, and stays so.
		await save("https://b.example", true);
		await changeAll(ada, "public");
		expect(await outbox(t)).toHaveLength(1);
		await changeAll(ada, "private");
		expect(await outbox(t)).toEqual([]);
		await changeAll(ada, "public");
		expect(await outbox(t)).toEqual([]);
		expect((await bookmarks(t)).some((b) => b.toCurius)).toBe(false);
	});

	it(
		"goes out five at a time, however many saves start it",
		{ timeout: 15_000 },
		async () => {
			const t = setup();
			const ada = await sender(t, { timings: { graceMs: 0, gapMs: 60_000 } });
			for (let i = 0; i < 6; i++) {
				await share(ada, "quote", "public", `https://example.com/${i}`);
			}
			const sent = async () => (await ada.fake()).writes.length;
			// Every save has started a drain of its own.
			await vi.waitFor(
				async () => expect(await outbox(t)).toHaveLength(1),
				9000
			);
			for (let i = 0; i < 3; i++) await ada.drain();
			expect(await sent()).toBe(5);
			// The pause is over.
			await t.run(async (ctx) => {
				const row = await ctx.db.query("curiusCredentials").first();
				if (!row?.sendBurst) throw new Error("Nothing was counted");
				const lastAt = Date.now() - 60_001;
				await ctx.db.patch(row._id, {
					sendBurst: { ...row.sendBurst, lastAt },
				});
			});
			await ada.drain();
			expect(await sent()).toBe(6);
		}
	);

	it("doesn't give away the title of a private bookmark", async () => {
		const t = setup();
		const ada = await sender(t, waiting);
		const url = "https://example.com/p";
		await ada.as.mutation(api.bookmarks.create, {
			url,
			title: "my own secret words",
			visibility: "private",
		});
		await share(ada, "quote", "public", url);
		await changeJobs(t, { nextAttemptAt: 0 });
		await ada.drain();
		const { writes } = await ada.fake();
		expect(writes).toHaveLength(1);
		expect(JSON.stringify(writes)).not.toContain("secret");
	});

	it("is checked again just before sending", async () => {
		const t = setup();
		const ada = await sender(t, waiting);
		await share(ada, "changed my mind", "friends");
		await ada.as.mutation(api.bookmarks.create, {
			url: "https://b.example",
			toCurius: true,
		});
		expect(await outbox(t)).toHaveLength(2);
		// Behind the queue's back, as a change racing with the send would be.
		await t.run(async (ctx) => {
			const h = await ctx.db.query("highlights").first();
			if (h) await ctx.db.patch(h._id, { visibility: "private" });
			const b = await ctx.db.query("bookmarks").first();
			if (b) await ctx.db.patch(b._id, { visibility: "private" });
		});
		await changeJobs(t, { nextAttemptAt: 0 });
		await ada.drain();
		expect((await ada.fake()).writes).toEqual([]);
		expect(await outbox(t)).toEqual([]);
	});

	it("can be taken back in the first moments", async () => {
		const t = setup();
		const ada = await sender(t, waiting);
		const one = await share(ada, "one", "friends");
		const two = await share(ada, "two", "friends");
		await share(ada, "three", "friends");
		await ada.drain();
		expect((await ada.fake()).writes).toEqual([]);

		await ada.as.mutation(api.highlights.remove, { id: one._id });
		await ada.as.mutation(api.highlights.update, {
			id: two._id,
			toCurius: false,
		});
		expect(await outbox(t)).toHaveLength(1);
		await ada.as.mutation(api.curius.setSendNewSaves, { on: false });
		expect(await outbox(t)).toEqual([]);
	});
});

describe("a copy on Curius", () => {
	const url = "https://example.com/a";
	const readAs = async (user: User, text: string) => {
		const found = await user.as.query(api.highlights.getByUrl, { url });
		if (!Array.isArray(found)) throw new Error("Expected a list");
		return found.find((h) => h.text === text);
	};

	it("is made once, and mentioned only to its owner", async () => {
		const t = setup();
		const ada = await sender(t);
		const bob = await signUp(t, "bob");
		await befriend(t, ada.id, bob.id);
		await share(ada, "sent", "friends", url);
		await vi.waitUntil(
			async () => (await readAs(ada, "sent"))?.curius?.state === "sent"
		);
		await ada.drain();
		await ada.as.mutation(api.curius.importAgain, {});
		await imported(ada);
		expect((await ada.fake()).writes).toHaveLength(1);
		expect(await highlights(t)).toHaveLength(1);

		const paginationOpts = firstPage;
		const userId = ada.id;
		const views = JSON.stringify([
			await readAs(bob, "sent"),
			await bob.as.query(api.feed.home, {}),
			await bob.as.query(api.feed.feedHighlights, { paginationOpts }),
			await bob.as.query(api.feed.feedBookmarks, { paginationOpts }),
			await bob.as.query(api.search.search, { q: "sent" }),
			await bob.as.query(api.users.getUserHighlights, {
				userId,
				paginationOpts,
			}),
			await bob.as.query(api.users.getUserHighlights, {
				userId,
				paginationOpts,
				search: "sent",
			}),
			await bob.as.query(api.users.getUserBookmarks, {
				userId,
				paginationOpts,
			}),
		]);
		expect(views.match(/"sent"/g)?.length).toBeGreaterThan(4);
		expect(views).not.toMatch(/curius/i);
		expect(views).not.toMatch(/externalId|importedAt/);
	});

	it("is removed only if Gloss made it, and only by its owner", async () => {
		const t = setup();
		const ada = await sender(t, {
			library: [{ url, highlights: ["imported"] }],
		});
		const bob = await signUp(t, "bob");
		const { _id: highlightId } = await share(ada, "sent", "friends", url);
		await vi.waitUntil(
			async () => (await readAs(ada, "sent"))?.curius?.createdByGloss
		);
		const importedId = (await readAs(ada, "imported"))?._id;
		if (!importedId) throw new Error("Nothing imported");
		for (const [user, id] of [
			[ada, importedId],
			[bob, highlightId],
		] as const) {
			await expect(
				user.as.mutation(api.curius.removeCopy, { highlightId: id })
			).rejects.toThrow(/can't remove/);
		}
		await ada.as.mutation(api.highlights.remove, { id: importedId });

		await ada.as.mutation(api.curius.removeCopy, { highlightId });
		await vi.waitUntil(
			async () => (await readAs(ada, "sent"))?.curius?.state === "none"
		);
		const { writes } = await ada.fake();
		expect(writes.map((w) => w.procedure)).toEqual([
			"highlight.saveSnippet",
			"highlight.delete",
		]);
	});

	describe("of a page", () => {
		const pageOf = async (user: User) => {
			const found = await user.as.query(api.bookmarks.checkUrl, { url });
			if (!found) throw new Error("No bookmark");
			return found;
		};
		const settled = (t: T) =>
			vi.waitUntil(async () => (await outbox(t)).length === 0);
		const savePage = (user: User) =>
			user.as.mutation(api.bookmarks.create, { url, toCurius: true });
		const procedures = async (user: Awaited<ReturnType<typeof sender>>) =>
			(await user.fake()).writes.map((w) => w.procedure);

		it("is made even if someone else has saved it there", async () => {
			const t = setup();
			const ada = await sender(t, {
				knownPages: [{ url, highlights: ["words"] }],
			});
			await savePage(ada);
			await settled(t);
			expect((await pageOf(ada)).curius).toMatchObject({
				state: "sent",
				createdByGloss: true,
			});
			// Nor are their highlights the user's.
			await share(ada, "words", "public", url);
			await settled(t);
			expect(await procedures(ada)).toEqual([
				"bookmark.create",
				"highlight.saveSnippet",
			]);
			expect((await ada.fake()).library).toMatchObject([
				{ url, highlights: ["words"] },
			]);
		});

		it("can be removed, by its owner, once its highlights are", async () => {
			const t = setup();
			// More sends than go out without a pause.
			const ada = await sender(t, { timings: { graceMs: 0, gapMs: 0 } });
			const bob = await signUp(t, "bob");
			const { _id: bookmarkId, urlHash } = await savePage(ada);
			const { _id: highlightId } = await share(ada, "words", "public", url);
			await settled(t);
			const remove = (user: User, what: object) =>
				user.as.mutation(api.curius.removeCopy, what);
			for (const what of [{ bookmarkId }, { urlHash }]) {
				await expect(remove(bob, what)).rejects.toThrow(/can't remove/);
				await expect(remove(ada, what)).rejects.toThrow(/highlights .* first/);
			}
			// The page was wanted there itself, so it isn't left over.
			expect(await remove(ada, { highlightId })).toEqual({
				leftOnCurius: null,
			});
			await remove(ada, { bookmarkId });
			await settled(t);
			expect((await pageOf(ada)).curius?.state).toBe("none");
			expect((await ada.fake()).library).toEqual([]);

			// It can go there again.
			await ada.as.mutation(api.bookmarks.update, {
				id: bookmarkId,
				toCurius: true,
			});
			await settled(t);
			expect((await pageOf(ada)).curius?.state).toBe("sent");
			// Deleted from Gloss, it is still there until the user says so.
			const deleted = await ada.as.mutation(api.bookmarks.remove, {
				id: bookmarkId,
			});
			expect(deleted.leftOnCurius).toEqual({ urlHash });
			expect((await ada.fake()).library).toHaveLength(1);
			await remove(ada, { urlHash });
			await settled(t);
			expect((await ada.fake()).library).toEqual([]);
		});

		it("is offered for removal after its last highlight", async () => {
			const t = setup();
			const ada = await sender(t);
			const one = await share(ada, "one", "public", url);
			const two = await share(ada, "two", "public", url);
			await settled(t);
			const remove = (id: Doc<"highlights">["_id"]) =>
				ada.as.mutation(api.highlights.remove, { id });
			expect((await remove(one._id)).leftOnCurius).toBeNull();
			const { leftOnCurius } = await remove(two._id);
			expect(leftOnCurius).toEqual({ urlHash: two.urlHash });
			await settled(t);
			expect((await ada.fake()).library).toHaveLength(1);
			await ada.as.mutation(api.curius.removeCopy, {
				urlHash: two.urlHash,
			});
			await settled(t);
			expect((await ada.fake()).library).toEqual([]);
		});

		it("shows on its bookmark even if only a highlight brought it", async () => {
			const t = setup();
			const ada = await sender(t);
			const { _id: bookmarkId } = await ada.as.mutation(api.bookmarks.create, {
				url,
				visibility: "private",
			});
			expect((await pageOf(ada)).curius?.state).toBe("none");
			const h = await share(ada, "words", "public", url);
			await settled(t);
			const sent = { state: "sent", createdByGloss: true };
			expect(await pageOf(ada)).toMatchObject({
				visibility: "private",
				toCurius: false,
				curius: sent,
			});

			// The highlight goes, the page stays there, and still says so.
			await ada.as.mutation(api.highlights.remove, { id: h._id });
			await settled(t);
			expect((await pageOf(ada)).curius).toMatchObject(sent);

			// Kept, because the user has added to it there.
			const [page] = (await ada.fake()).library;
			if (!page) throw new Error("Not saved");
			await ada.fake({ library: [{ ...page, note: "Mine now" }] });
			await ada.as.mutation(api.curius.removeCopy, { bookmarkId });
			await settled(t);
			expect((await pageOf(ada)).curius).toMatchObject({
				...sent,
				createdByGloss: false,
			});
		});

		it("is no longer shown once removed, if a highlight brought it", async () => {
			const t = setup();
			const ada = await sender(t);
			const { _id: bookmarkId } = await ada.as.mutation(api.bookmarks.create, {
				url,
				visibility: "private",
			});
			const h = await share(ada, "words", "public", url);
			await settled(t);
			await ada.as.mutation(api.curius.removeCopy, { highlightId: h._id });
			await ada.as.mutation(api.curius.removeCopy, { bookmarkId });
			await settled(t);
			expect((await pageOf(ada)).curius?.state).toBe("none");
			expect((await ada.fake()).library).toEqual([]);
		});

		it("is left alone if it was there before", async () => {
			const t = setup();
			const ada = await sender(t, { library: [{ url }] });
			const h = await share(ada, "words", "public", url);
			await settled(t);
			const removed = await ada.as.mutation(api.highlights.remove, {
				id: h._id,
			});
			expect(removed.leftOnCurius).toBeNull();
			const { _id: bookmarkId, urlHash, curius } = await pageOf(ada);
			expect(curius).toMatchObject({ state: "sent", createdByGloss: false });
			for (const what of [{ bookmarkId }, { urlHash }]) {
				await expect(
					ada.as.mutation(api.curius.removeCopy, what)
				).rejects.toThrow(/can't remove/);
			}
			await settled(t);
			expect((await ada.fake()).library).toHaveLength(1);
		});

		it.each([
			{ note: "Mine now" },
			{ tags: ["mine"] },
			{ favorite: true },
			{ toRead: true },
			{ highlights: ["mine"] },
		])("is kept there once the user added to it: %o", async (addition) => {
			const t = setup();
			const ada = await sender(t);
			const { _id: bookmarkId } = await savePage(ada);
			await settled(t);
			const [page] = (await ada.fake()).library;
			if (!page) throw new Error("Not saved");
			await ada.fake({ library: [{ ...page, ...addition }] });
			await ada.as.mutation(api.curius.removeCopy, { bookmarkId });
			await settled(t);
			expect((await ada.fake()).library).toHaveLength(1);
			expect(await procedures(ada)).toEqual(["bookmark.create"]);
			expect((await pageOf(ada)).curius).toMatchObject({
				state: "sent",
				createdByGloss: false,
			});
		});
	});

	describe("being removed", () => {
		type Sender = Awaited<ReturnType<typeof sender>>;
		const claimNext = (t: T, user: User) =>
			t.mutation(internal.curiusOutbox.claim, { userId: user.id });
		type Claimed = NonNullable<Awaited<ReturnType<typeof claimNext>>>;
		const finish = (
			t: T,
			{ jobId, lease }: Claimed,
			result: { curiusId?: string; createdPage?: string } = {}
		) =>
			t.mutation(internal.curiusOutbox.complete, {
				jobId,
				lease,
				curiusUserId: "curius_ada",
				...result,
			});
		/** A highlight that is on Curius, without going through sending it. */
		const onCurius = async (t: T, user: User, n: number) => {
			const h = await highlight(user, `sent ${n}`, "public", `${url}/${n}`);
			await t.run((ctx) =>
				ctx.db.patch(h._id, {
					curiusHighlightId: `${1000 + n}`,
					curiusOrigin: "gloss",
					curiusAccount: "curius_ada",
				})
			);
			return h._id;
		};
		const remove = (user: User, highlightId: Doc<"highlights">["_id"]) =>
			user.as.mutation(api.curius.removeCopy, { highlightId });
		const copyOf = async (user: User, id: Doc<"highlights">["_id"]) => {
			const { page } = await user.as.query(api.highlights.listMine, {
				paginationOpts: firstPage,
			});
			return page.find((h) => h._id === id)?.curius;
		};
		const never = { timings: { graceMs: 0, gapMs: 10 ** 9 } };
		const useUpPause = async (t: T) => {
			await t.run(async (ctx) => {
				const row = await ctx.db.query("curiusCredentials").first();
				const sendBurst = { count: 5, lastAt: Date.now() };
				if (row) await ctx.db.patch(row._id, { sendBurst });
			});
		};

		it("goes before every save, and doesn't wait out their pause", async () => {
			const t = setup();
			const ada = await sender(t, waiting);
			const id = await onCurius(t, ada, 1);
			await share(ada, "first", "public", "https://example.com/other");
			await share(ada, "same page", "public", `${url}/1`);
			await changeJobs(t, { nextAttemptAt: 0 });
			await useUpPause(t);
			// Not by the drain it starts, so as to look at each step.
			await ada.fake({ timings: { ...waiting.timings, gapMs: 10 ** 9 } });
			await t.run(async (ctx) => {
				const row = await ctx.db.get(id);
				if (!row) throw new Error("Missing");
				await ctx.db.insert("curiusOutbox", {
					userId: ada.id,
					urlHash: row.urlHash,
					kind: "deleteHighlight",
					highlightId: id,
					curiusId: "1001",
					operationId: "x",
					attempts: 0,
					rejections: 0,
					queuedAt: Date.now(),
					nextAttemptAt: 0,
				});
			});
			expect(await copyOf(ada, id)).toEqual({
				state: "sent",
				removing: true,
				createdByGloss: true,
			});
			const job = await claimNext(t, ada);
			expect(job?.payload.kind).toBe("deleteHighlight");
			expect(await claimNext(t, ada)).toBeNull();
			if (job) await finish(t, job);
			expect((await copyOf(ada, id))?.state).toBe("none");
			// The saves are still waiting for their own turn.
			expect(await claimNext(t, ada)).toBeNull();
			expect(await outbox(t)).toHaveLength(2);
		});

		it("goes out gradually when there is a lot to remove", async () => {
			const t = setup();
			const ada = await sender(t, {
				timings: { graceMs: 0, removalGapMs: 10 ** 9 },
			});
			await t.run(async (ctx) => {
				for (let n = 0; n < 12; n++) {
					await ctx.db.insert("curiusOutbox", {
						userId: ada.id,
						urlHash: `page ${n}`,
						kind: "deleteHighlight",
						curiusId: `${n}`,
						operationId: `${n}`,
						attempts: 0,
						rejections: 0,
						queuedAt: 0,
						nextAttemptAt: 0,
					});
				}
			});
			for (let n = 0; n < 10; n++) {
				const job = await claimNext(t, ada);
				if (!job) throw new Error(`Stopped at ${n}`);
				await finish(t, job);
			}
			expect(await claimNext(t, ada)).toBeNull();
			expect((await statusOf(ada)).sync).toMatchObject({
				waiting: 2,
				removing: 2,
			});
			await ada.fake({ timings: { graceMs: 0, removalGapMs: 0 } });
			expect(await claimNext(t, ada)).not.toBeNull();
		});

		it("only cancels what hasn't been sent yet", async () => {
			const t = setup();
			const ada = await sender(t, waiting);
			const h = await share(ada, "words", "public", url);
			const b = await ada.as.mutation(api.bookmarks.create, {
				url,
				toCurius: true,
			});
			await remove(ada, h._id);
			await ada.as.mutation(api.curius.removeCopy, { bookmarkId: b._id });
			expect(await outbox(t)).toEqual([]);
			await ada.drain();
			expect((await ada.fake()).writes).toEqual([]);
			expect((await copyOf(ada, h._id))?.state).toBe("none");
		});

		it("waits for a save on its way, then takes it back", async () => {
			const t = setup();
			const ada = await sender(t, waiting);
			const h = await share(ada, "words", "public", url);
			await changeJobs(t, { nextAttemptAt: 0 });
			const save = await claimNext(t, ada);
			if (!save) throw new Error("Nothing to send");
			await remove(ada, h._id);
			// Nothing may overtake it.
			expect(await outbox(t)).toMatchObject([{ kind: "saveHighlight" }]);
			expect(await claimNext(t, ada)).toBeNull();
			await finish(t, save, { curiusId: "1000", createdPage: url });
			expect((await outbox(t)).map((job) => job.kind)).toEqual([
				"deleteHighlight",
				"deletePage",
			]);
			const first = await claimNext(t, ada);
			expect(first?.payload.kind).toBe("deleteHighlight");
			// The page goes only once its highlight has.
			expect(await claimNext(t, ada)).toBeNull();
			if (first) await finish(t, first);
			expect((await claimNext(t, ada))?.payload.kind).toBe("deletePage");
		});

		it.each(["removed", "made private", "deleted"])(
			"takes back a page %s while it was being sent",
			async (how) => {
				const t = setup();
				const ada = await sender(t, waiting);
				const { _id: id } = await ada.as.mutation(api.bookmarks.create, {
					url,
					toCurius: true,
				});
				await changeJobs(t, { nextAttemptAt: 0 });
				const save = await claimNext(t, ada);
				if (!save) throw new Error("Nothing to send");
				if (how === "removed") {
					await ada.as.mutation(api.curius.removeCopy, { bookmarkId: id });
				} else if (how === "deleted") {
					await ada.as.mutation(api.bookmarks.remove, { id });
				} else {
					const visibility = "private" as const;
					await ada.as.mutation(api.bookmarks.update, { id, visibility });
				}
				await finish(t, save, { curiusId: "7", createdPage: url });
				expect(await outbox(t)).toMatchObject([{ kind: "deletePage" }]);
			}
		);

		it("goes on while publishing is paused, but not when shut off", async () => {
			const t = setup();
			const ada: Sender = await sender(t, never);
			const { _id: id } = await share(ada, "words", "public", url);
			await vi.waitUntil(async () => (await copyOf(ada, id))?.state === "sent");
			await ada.fake({ savingToCurius: "paused" });
			await share(ada, "held back", "public", `${url}/2`);
			await remove(ada, id);
			await vi.waitUntil(async () => (await copyOf(ada, id))?.state === "none");
			await t.mutation(internal.curiusWorker.sweep, {});
			expect((await ada.fake()).writes.map((w) => w.procedure)).toEqual([
				"highlight.saveSnippet",
				"highlight.delete",
			]);
			expect(await outbox(t)).toMatchObject([{ kind: "saveHighlight" }]);

			const other = await onCurius(t, ada, 3);
			await ada.fake({ savingToCurius: false });
			await expect(remove(ada, other)).rejects.toThrow(/can't remove/);
		});

		it("can be asked for after sending was turned off", async () => {
			const t = setup();
			const ada = await sender(t);
			const { _id: id } = await share(ada, "words", "public", url);
			const other = await share(ada, "more", "public", `${url}/2`);
			await vi.waitUntil(async () => (await outbox(t)).length === 0);
			await ada.as.mutation(api.curius.setSendNewSaves, { on: false });
			const { leftOnCurius } = await remove(ada, id);
			if (!leftOnCurius) throw new Error("The page should be left over");
			await ada.as.mutation(api.curius.removeCopy, leftOnCurius);
			// Deleting from Gloss takes the copy along as well.
			await ada.as.mutation(api.highlights.remove, { id: other._id });
			await vi.waitUntil(async () => (await outbox(t)).length === 0);
			expect((await copyOf(ada, id))?.state).toBe("none");
			expect((await ada.fake()).library).toMatchObject([
				{ url: `${url}/2`, highlights: [null] },
			]);
			// Nothing new goes there.
			await share(ada, "late", "public", `${url}/3`);
			expect(await outbox(t)).toEqual([]);
		});

		it("is never given up on, and mentioned after leaving Gloss", async () => {
			const t = setup();
			const ada = await sender(t, waiting);
			const id = await onCurius(t, ada, 1);
			const setBurst = (removalBurst?: { count: number; lastAt: number }) =>
				t.run(async (ctx) => {
					const row = await ctx.db.query("curiusCredentials").first();
					if (row) await ctx.db.patch(row._id, { removalBurst });
				});
			// Keeps the drain it starts from sending it.
			await setBurst({ count: 10, lastAt: Date.now() });
			await ada.as.mutation(api.highlights.remove, { id });
			expect((await statusOf(ada)).sync.removing).toBe(1);
			for (let i = 0; i < 8; i++) {
				await setBurst();
				await changeJobs(t, { nextAttemptAt: 0, queuedAt: 0 });
				const job = await claimNext(t, ada);
				if (!job) throw new Error(`Given up after ${i}`);
				await t.mutation(internal.curiusOutbox.fail, {
					jobId: job.jobId,
					lease: job.lease,
					reason: "unexpected_response",
				});
			}
			expect((await statusOf(ada)).sync.removing).toBe(1);
			expect((await statusOf(ada)).heldSaves).toBe(0);
		});

		it("sums up for every page how syncing goes", async () => {
			const t = setup();
			const ada = await sender(t);
			const bob = await signUp(t, "bob");
			const seenBy = async (user: User) =>
				(await user.as.query(api.users.getSettings, {}))?.curiusSync;
			const fail = (cause: "login" | "changed" | "unreachable" | null) =>
				t.run(async (ctx) => {
					const row = await ctx.db.query("curiusCredentials").first();
					const trouble = cause
						? { cause, since: 1, lastAt: Date.now(), failures: 99 }
						: undefined;
					if (row) await ctx.db.patch(row._id, { trouble });
				});
			expect(await seenBy(bob)).toBeNull();
			expect(await seenBy(ada)).toBe("ok");
			await fail("login");
			expect(await seenBy(ada)).toBe("login");
			await fail("changed");
			expect(await seenBy(ada)).toBe("trouble");
			await fail(null);
			await ada.as.mutation(api.curius.disconnect, {});
			expect(await seenBy(ada)).toBeNull();
		});

		it("still says it is public while it can't be done", async () => {
			const t = setup();
			const ada = await sender(t);
			const { _id: id } = await share(ada, "words", "public", url);
			await vi.waitUntil(async () => (await copyOf(ada, id))?.state === "sent");
			await ada.fake({ failWith: 503 });
			await remove(ada, id);
			await vi.waitUntil(async () => (await outbox(t))[0]?.attempts === 1);
			expect(await copyOf(ada, id)).toMatchObject({
				state: "sent",
				removing: true,
			});
			// Turning sending off stops saves, not this.
			await share(ada, "more", "public", `${url}/2`);
			await ada.as.mutation(api.curius.setSendNewSaves, { on: false });
			await ada.fake({ failWith: null });
			await vi.waitUntil(async () => !(await outbox(t))[0]?.leaseToken);
			expect(await outbox(t)).toMatchObject([{ kind: "deleteHighlight" }]);
			await t.run(async (ctx) => {
				const row = await ctx.db.query("curiusCredentials").first();
				if (row) await ctx.db.patch(row._id, { trouble: undefined });
			});
			await changeJobs(t, { nextAttemptAt: 0 });
			await t.mutation(internal.curiusWorker.sweep, {});
			await vi.waitUntil(async () => (await copyOf(ada, id))?.state === "none");
		});
	});

	it("is taken back if the highlight went while it was being sent", async () => {
		const t = setup();
		const ada = await sender(t, waiting);
		const { _id: id } = await share(ada, "gone", "friends");
		await changeJobs(t, { nextAttemptAt: 0 });
		const claim = () =>
			t.mutation(internal.curiusOutbox.claim, { userId: ada.id });
		const job = await claim();
		if (!job) throw new Error("Nothing to send");
		expect(await claim()).toBeNull();
		await ada.as.mutation(api.highlights.remove, { id });
		await t.mutation(internal.curiusOutbox.complete, {
			jobId: job.jobId,
			lease: job.lease,
			curiusUserId: "curius_ada",
			curiusId: "1000",
			// It brought its page along, which has to go with it.
			createdPage: url,
		});
		expect(await outbox(t)).toMatchObject([
			{ kind: "deleteHighlight", curiusId: "1000" },
			{ kind: "deletePage" },
		]);
	});
});

describe("the same highlight in both places", () => {
	it("is matched by id only for someone who sees it on Curius too", async () => {
		const t = setup();
		const url = "https://example.com/a";
		const ada = await signUpWithCurius(t, "ada", {
			library: [{ url, highlights: ["shared"] }],
		});
		const bob = await signUpWithCurius(t, "bob");
		await befriend(t, ada.id, bob.id);
		await connectCurius(ada);
		await connectCurius(bob);
		const [stored] = await highlights(t);
		const externalId = stored?.externalId;
		if (!externalId) throw new Error("Nothing imported");
		const idsSeen = async () => {
			const onPage = await bob.as.query(api.highlights.getByUrl, { url });
			if (!Array.isArray(onPage)) throw new Error("Expected a list");
			const { items } = await bob.as.query(api.feed.home, {});
			return [
				onPage[0]?.externalId,
				...items.flatMap((i) => (i.kind === "highlight" ? [i.externalId] : [])),
			];
		};
		expect(await idsSeen()).toEqual([undefined, undefined]);
		await t.mutation(internal.curius.storeFriends, {
			userId: bob.id,
			people: [],
			items: [
				{
					kind: "highlight",
					externalId,
					url,
					text: "shared",
					authorId: "curius_ada",
					authorName: "ada",
					createdAt: 1,
				},
			],
		});
		expect(await idsSeen()).toEqual([externalId, externalId]);
	});
});

describe("when Curius doesn't cooperate", () => {
	it("retries under the same operation id", async () => {
		const t = setup();
		const ada = await sender(t, waiting);
		await share(ada, "x", "friends");
		const [before] = await outbox(t);
		await ada.fake({ failWith: 500 });
		await changeJobs(t, { nextAttemptAt: 0 });
		await ada.drain();
		const [after] = await outbox(t);
		expect(after).toMatchObject({
			operationId: before?.operationId,
			attempts: 1,
			rejections: 0,
		});
		expect(after?.nextAttemptAt).toBeGreaterThan(Date.now());
		// One failure is not worth mentioning.
		expect((await statusOf(ada)).sync).toMatchObject({
			state: "ok",
			waiting: 1,
		});
	});

	it("holds saves that waited for days until the user decides", async () => {
		const t = setup();
		const ada = await sender(t, waiting);
		await share(ada, "x", "friends");
		const queuedAt = Date.now() - 4 * 24 * 60 * 60 * 1000;
		await changeJobs(t, { nextAttemptAt: 0, queuedAt });
		await ada.drain();
		expect(await statusOf(ada)).toMatchObject({
			heldSaves: 1,
			sync: { waiting: 0 },
		});
		expect((await ada.fake()).writes).toEqual([]);
		await ada.as.mutation(api.curius.resolveHeld, { send: true });
		await vi.waitUntil(async () => (await ada.fake()).writes.length === 1);
	});

	it("stops after a refusal, keeping the save", async () => {
		const t = setup();
		const ada = await sender(t);
		await ada.fake({ failWith: 403 });
		await share(ada, "kept", "friends");
		await vi.waitUntil(
			async () => (await statusOf(ada)).sync.state === "not_permitted"
		);
		expect(await highlights(t)).toHaveLength(1);
		const { requests } = await ada.fake({ failWith: null });
		await changeJobs(t, { nextAttemptAt: 0 });
		await ada.drain();
		expect((await ada.fake()).requests).toHaveLength(requests.length);
	});

	it("stops everyone only when several people hit the same wall", async () => {
		const t = setup();
		await t.mutation(internal.curiusOutbox.control, { writes: "on" });
		vi.spyOn(console, "error").mockImplementation(() => {});
		const report = async (name: string, times: number) => {
			const { id: userId } = await signUp(t, name);
			const connection = { userId, connectedAt: 1, lastSentAt: 1 };
			await t.run((ctx) => ctx.db.insert("curiusCredentials", connection));
			for (let i = 0; i < times; i++) {
				const jobId = await t.run((ctx) =>
					ctx.db.insert("curiusOutbox", {
						userId,
						kind: "saveHighlight",
						operationId: "o",
						urlHash: "h",
						attempts: 1,
						rejections: 0,
						queuedAt: 1,
						nextAttemptAt: 1,
						leaseToken: "lease",
					})
				);
				await t.mutation(internal.curiusOutbox.fail, {
					jobId,
					lease: "lease",
					reason: "unexpected_response",
				});
			}
		};
		const writes = async () =>
			(await t.query(internal.curiusOutbox.controlStatus, {})).writes;
		await report("one", 20);
		for (const name of ["two", "three", "four"]) await report(name, 1);
		expect(await writes()).toBe("on");
		await report("five", 1);
		expect(await writes()).toBe("paused");
	});
});

describe("friends' saves on Curius", () => {
	it("are the user's own copy, matched to a page without asking Curius", async () => {
		const t = setup();
		const author = { id: "c9", name: "Grace", handle: "grace" };
		const page = { url: "https://example.com/read" };
		const ada = await signUpWithCurius(t, "ada", {
			friendHighlights: [
				{ ...page, text: "their words", author },
				{ url: "javascript:alert(1)", text: "bad", author },
			],
		});
		const bob = await signUpWithCurius(t, "bob");
		await connectCurius(ada);
		await t.action(internal.curiusWorker.refreshFriends, { userId: ada.id });
		const { requests } = await ada.fake();
		const urlHash = await hashPage(`${page.url}/?utm_source=x#part`);
		const bucket = { urlHashPrefix: urlHash.slice(0, 4) };
		const nothing = { items: [], truncated: false };
		expect(await ada.as.query(api.curius.pageHighlights, bucket)).toMatchObject(
			{ items: [{ urlHash, text: "their words", author }], truncated: false }
		);
		expect(
			await ada.as.query(api.curius.pageHighlights, { urlHashPrefix: "0000" })
		).toEqual(nothing);
		const feedOf = async (client: Pick<User["as"], "query">) =>
			(await client.query(api.curius.friendFeed, {})).items;
		expect(await feedOf(ada.as)).toHaveLength(1);
		expect((await ada.fake()).requests).toHaveLength(requests.length);
		for (const client of [bob.as, t]) {
			expect(await client.query(api.curius.pageHighlights, bucket)).toEqual(
				nothing
			);
			expect(await feedOf(client)).toEqual([]);
		}

		await t.run(async (ctx) => {
			for (const row of await ctx.db.query("curiusActivityCache").collect()) {
				await ctx.db.patch(row._id, { fetchedAt: 1 });
			}
		});
		await t.mutation(internal.curius.deleteStaleFriends, {});
		expect(await feedOf(ada.as)).toEqual([]);
	});
});
