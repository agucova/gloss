import { describe, expect, it } from "vitest";

import type { Id } from "./_generated/dataModel";

import { api } from "./_generated/api";
import {
	befriend,
	highlight,
	setup,
	signUp,
	type T,
	type User,
} from "./testkit.helpers";

const DAY = 24 * 60 * 60 * 1000;
const at = (path: string) => `https://example.com/${path}`;

async function save(user: User, path: string, tags: string[] = []) {
	return user.as.mutation(api.bookmarks.create, {
		url: at(path),
		title: `Title ${path}`,
		tags,
		visibility: "public",
	});
}

/** Put items on different days: the first one is the oldest. */
async function dateInOrder(t: T, ids: (Id<"bookmarks"> | Id<"highlights">)[]) {
	const start = Date.now() - 100 * DAY;
	await t.run(async (ctx) => {
		for (const [i, id] of ids.entries()) {
			await ctx.db.patch(id, { savedAt: start + i * DAY });
		}
	});
}

describe("the library", () => {
	const listAll = async (
		user: User,
		numItems: number,
		args: { tagId?: Id<"tags">; withFriends?: boolean } = {}
	) => {
		const rows = [];
		let cursor: string | null = null;
		for (let i = 0; i < 30; i++) {
			const result: Awaited<
				ReturnType<typeof user.as.query<typeof api.library.pages>>
			> = await user.as.query(api.library.pages, {
				...args,
				paginationOpts: { numItems, cursor },
			});
			rows.push(...result.page);
			if (result.isDone) return rows;
			cursor = result.continueCursor;
		}
		throw new Error("Never done");
	};

	it("has one row per page, by its newest item, however it is paged", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		const saved = await save(ada, "saved");
		const both = await save(ada, "both");
		const only = await highlight(ada, "only", "private", at("only"));
		const late = await highlight(ada, "late", "private", at("both"));
		const more = await highlight(ada, "more", "private", at("only"));
		await dateInOrder(t, [both._id, only._id, saved._id, more._id, late._id]);

		for (const numItems of [1, 2, 50]) {
			const rows = await listAll(ada, numItems);
			expect(rows.map((r) => r.url)).toEqual([
				at("both"),
				at("only"),
				at("saved"),
			]);
			expect(rows.map((r) => r.highlights.total)).toEqual([1, 2, 0]);
			expect(rows.map((r) => r.bookmark?.title)).toEqual([
				"Title both",
				undefined,
				"Title saved",
			]);
		}
	});

	it("doesn't lose or repeat pages imported with the same date", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		const ids: (Id<"bookmarks"> | Id<"highlights">)[] = [];
		for (let i = 0; i < 7; i++) {
			ids.push((await save(ada, `p${i}`))._id);
			ids.push((await highlight(ada, "x", "private", at(`p${i}`)))._id);
		}
		await t.run(async (ctx) => {
			for (const id of ids) await ctx.db.patch(id, { savedAt: 1000 });
		});
		const urls = (await listAll(ada, 3)).map((r) => r.url);
		expect(urls).toHaveLength(7);
		expect(new Set(urls).size).toBe(7);
	});

	it("sends ten passages in page order, and all of them on request", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		const eve = await signUp(t, "eve");
		for (let i = 0; i < 12; i++) {
			const { _id } = await highlight(ada, `passage ${i}`, "private");
			await t.run(async (ctx) => {
				const row = await ctx.db.get(_id);
				if (!row) throw new Error("gone");
				const start = 100 - i;
				await ctx.db.patch(_id, {
					selector: {
						...row.selector,
						position: { type: "TextPositionSelector", start, end: start + 1 },
					},
				});
			});
		}
		const [row] = await listAll(ada, 20);
		expect(row?.highlights.total).toBe(12);
		expect(row?.highlights.items).toHaveLength(10);
		expect(row?.highlights.items[0]?.text).toBe("passage 11");

		const urlHash = row?.urlHash ?? "";
		const all = await ada.as.query(api.library.pageHighlights, { urlHash });
		expect(all).toHaveLength(12);
		expect(all.at(-1)?.text).toBe("passage 0");
		expect(await eve.as.query(api.library.pageHighlights, { urlHash })).toEqual(
			[]
		);
		expect(await t.query(api.library.pageHighlights, { urlHash })).toEqual([]);
	});

	it("filters by the reader's own tags", async () => {
		const t = setup();
		const [ada, eve] = [await signUp(t, "ada"), await signUp(t, "eve")];
		const old = await save(ada, "old", ["go"]);
		await save(ada, "other");
		const recent = await save(ada, "new", ["go"]);
		await dateInOrder(t, [recent._id, old._id]);
		const tagId = old.tags[0]!._id;
		for (const numItems of [1, 10]) {
			expect(
				(await listAll(ada, numItems, { tagId })).map((r) => r.url)
			).toEqual([at("old"), at("new")]);
		}
		expect(await listAll(eve, 10, { tagId })).toEqual([]);
	});

	it("shows what most friends marked, and only what they share", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		const [bob, cat, eve] = [
			await signUp(t, "bob"),
			await signUp(t, "cat"),
			await signUp(t, "eve"),
		];
		await befriend(t, ada.id, bob.id);
		await befriend(t, cat.id, ada.id);
		await save(ada, "a", ["to-read"]);
		await save(ada, "quiet");
		await highlight(bob, "The shared passage.", "friends");
		await highlight(cat, "the shared   passage", "public");
		await highlight(cat, "a later one of cat's", "friends");
		await highlight(bob, "bob's secret", "private");
		await highlight(eve, "a stranger's", "public");

		const rows = await listAll(ada, 10, { withFriends: true });
		expect(rows.map((r) => r.friends)).toMatchObject([
			null,
			{ total: 3, person: { name: expect.stringMatching(/bob|cat/) } },
		]);
		expect(rows[1]?.friends?.text.toLowerCase()).toContain("shared");
		expect((await listAll(ada, 10))[1]).not.toHaveProperty("friends");

		const { items } = await ada.as.query(api.bookmarks.listReadLater, {});
		expect(items[0]?.friends?.map((f) => f.name).toSorted()).toEqual([
			"bob",
			"cat",
		]);
		expect(items[0]?.passage?.text.toLowerCase()).toContain("shared");
	});

	it("doesn't name a friend who saved a page only for themselves", async () => {
		const t = setup();
		const [ada, bob] = [await signUp(t, "ada"), await signUp(t, "bob")];
		await befriend(t, ada.id, bob.id);
		await save(ada, "a", ["to-read"]);
		const { _id } = await save(bob, "a");
		const friends = async () =>
			(await ada.as.query(api.bookmarks.listReadLater, {})).items[0]?.friends;
		expect(await friends()).toMatchObject([{ name: "bob" }]);
		await bob.as.mutation(api.bookmarks.update, {
			id: _id,
			visibility: "private",
		});
		expect(await friends()).toEqual([]);
	});
});

describe("changing tags", () => {
	const tagsOf = async (user: User) =>
		Object.fromEntries(
			(await user.as.query(api.bookmarks.listTags, {})).map((tag) => [
				tag.name,
				tag.bookmarkCount,
			])
		);
	const idOf = async (user: User, name: string) => {
		const tags = await user.as.query(api.bookmarks.listTags, {});
		const tag = tags.find((other) => other.name === name);
		if (!tag) throw new Error(`No tag ${name}`);
		return tag._id;
	};

	it("renames, unless the name is taken or reserved", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		await save(ada, "a", ["one"]);
		await save(ada, "b", ["two"]);
		const id = await idOf(ada, "one");
		const rename = (name: string) =>
			ada.as.mutation(api.tags.rename, { id, name });
		expect(await rename(" Two ")).toEqual({ conflict: await idOf(ada, "two") });
		await expect(rename("favorites")).rejects.toThrow("reserved");
		await expect(rename("  ")).rejects.toThrow("needs a name");
		expect(await tagsOf(ada)).toEqual({ one: 1, two: 1 });
		expect(await rename("Uno")).toEqual({ conflict: null });
		expect(await tagsOf(ada)).toEqual({ uno: 1, two: 1 });
	});

	it("merges without doubling, and puts back exactly what was there", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		await save(ada, "a", ["js"]);
		await save(ada, "b", ["js", "javascript"]);
		await save(ada, "c", ["javascript", "ecma"]);
		const before = await tagsOf(ada);
		const into = await idOf(ada, "javascript");
		const from = [await idOf(ada, "js"), await idOf(ada, "ecma"), into];
		const { undoId, pages } = await ada.as.mutation(api.tags.merge, {
			from,
			into,
		});
		expect(pages).toBe(3);
		expect(await tagsOf(ada)).toEqual({ javascript: 3 });

		await ada.as.mutation(api.tags.undo, { undoId });
		expect(await tagsOf(ada)).toEqual(before);
		await expect(ada.as.mutation(api.tags.undo, { undoId })).rejects.toThrow();
	});

	it("removes a tag but not its pages, and can undo it after one was deleted", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		const gone = await save(ada, "a", ["x"]);
		await save(ada, "b", ["x"]);
		const id = await idOf(ada, "x");
		const { undoId, pages } = await ada.as.mutation(api.tags.remove, { id });
		expect(pages).toBe(2);
		expect(await tagsOf(ada)).toEqual({});
		await ada.as.mutation(api.bookmarks.remove, { id: gone._id });
		await save(ada, "c", ["x"]);
		await ada.as.mutation(api.tags.undo, { undoId });
		expect(await tagsOf(ada)).toEqual({ x: 2 });
	});

	it("is only for one's own tags, not the built-in ones, and for an hour", async () => {
		const t = setup();
		const [ada, eve] = [await signUp(t, "ada"), await signUp(t, "eve")];
		await save(ada, "a", ["x", "favorites"]);
		await save(eve, "a", ["mine"]);
		const id = await idOf(ada, "x");
		const system = await idOf(ada, "favorites");
		await expect(eve.as.mutation(api.tags.remove, { id })).rejects.toThrow(
			"not found"
		);
		await expect(
			eve.as.mutation(api.tags.rename, { id, name: "y" })
		).rejects.toThrow("not found");
		await expect(
			eve.as.mutation(api.tags.merge, {
				from: [await idOf(eve, "mine")],
				into: id,
			})
		).rejects.toThrow("not found");
		await expect(
			ada.as.mutation(api.tags.remove, { id: system })
		).rejects.toThrow("can't be changed");

		const { undoId } = await ada.as.mutation(api.tags.remove, { id });
		await expect(eve.as.mutation(api.tags.undo, { undoId })).rejects.toThrow();
		await t.run((ctx) => ctx.db.patch(undoId, { expiresAt: Date.now() - 1 }));
		await expect(ada.as.mutation(api.tags.undo, { undoId })).rejects.toThrow(
			"can't be undone"
		);
	});

	it("sends nothing to Curius", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		await save(ada, "a", ["x", "y"]);
		const [from, into] = [await idOf(ada, "x"), await idOf(ada, "y")];
		await ada.as.mutation(api.tags.rename, { id: from, name: "z" });
		await ada.as.mutation(api.tags.merge, { from: [from], into });
		await ada.as.mutation(api.tags.remove, { id: into });
		expect(
			await t.run((ctx) => ctx.db.query("curiusOutbox").collect())
		).toEqual([]);
	});
});
