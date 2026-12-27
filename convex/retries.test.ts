import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Id } from "./_generated/dataModel";

import { api, internal } from "./_generated/api";
import {
	connectCurius,
	highlight,
	setup,
	signUp,
	signUpWithCurius,
	stubCuriusEnv,
	type T,
	type User,
} from "./testkit.helpers";

beforeEach(stubCuriusEnv);
afterEach(() => vi.unstubAllEnvs());

const clientId = "6f1c2b9a-8e4d-4f30-92ab-45cd6f1c2b9a";
const url = "https://example.com/page";

type Id3 = Id<"highlights"> | Id<"comments"> | Id<"bookmarks">;

interface Kind {
	table: "highlights" | "comments" | "bookmarks";
	/** Returns how to create one, which can be repeated. */
	prepare: (user: User) => Promise<(id?: string) => Promise<{ _id: Id3 }>>;
	remove: (user: User, id: Id3) => Promise<unknown>;
}

const kinds: Kind[] = [
	{
		table: "highlights",
		prepare: async (user) => (id) =>
			user.as.mutation(api.highlights.create, {
				url,
				text: "quote",
				selector: {
					quote: {
						type: "TextQuoteSelector",
						exact: "quote",
						prefix: "",
						suffix: "",
					},
				},
				toCurius: true,
				visibility: "public",
				clientId: id,
			}),
		remove: (user, id) =>
			user.as.mutation(api.highlights.remove, { id: id as Id<"highlights"> }),
	},
	{
		table: "comments",
		prepare: async (user) => {
			const { _id: highlightId } = await highlight(user, "about", "public");
			return (id) =>
				user.as.mutation(api.comments.create, {
					highlightId,
					content: "hello",
					mentionedUserIds: [user.id],
					clientId: id,
				});
		},
		remove: (user, id) =>
			user.as.mutation(api.comments.remove, { id: id as Id<"comments"> }),
	},
	{
		table: "bookmarks",
		prepare: async (user) => (id) =>
			user.as.mutation(api.bookmarks.create, {
				url,
				tags: ["one"],
				toCurius: true,
				visibility: "public",
				clientId: id,
			}),
		remove: (user, id) =>
			user.as.mutation(api.bookmarks.remove, { id: id as Id<"bookmarks"> }),
	},
];

const rows = (t: T, table: Kind["table"] | "curiusOutbox" | "clientCreates") =>
	t.run((ctx) => ctx.db.query(table).collect());

describe.each(kinds)("creating $table", ({ table, prepare, remove }) => {
	/** Rows not counting comments that are only marked as deleted. */
	const alive = async (t: T) =>
		(await rows(t, table)).filter((r) => !("deletedAt" in r && r.deletedAt));

	it("happens once for one id, one after another or at once", async () => {
		const t = setup();
		const ada = await signUpWithCurius(t, "ada", {
			savingToCurius: true,
			timings: { graceMs: 60_000 },
		});
		await connectCurius(ada, { sendNewSaves: true });
		const create = await prepare(ada);
		const [one, two] = await Promise.all([create(clientId), create(clientId)]);
		const three = await create(clientId.toUpperCase());
		expect([two._id, three._id]).toEqual([one._id, one._id]);
		expect(three).toEqual(one);
		expect(await alive(t)).toHaveLength(1);
		const mentions = await t.run((ctx) =>
			ctx.db.query("commentMentions").collect()
		);
		expect(mentions).toHaveLength(table === "comments" ? 1 : 0);
		expect(await rows(t, "curiusOutbox")).toHaveLength(
			table === "comments" ? 0 : 1
		);
	});

	it("doesn't bring back what was deleted since", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		const create = await prepare(ada);
		const { _id } = await create(clientId);
		await remove(ada, _id);
		await expect(create(clientId)).rejects.toMatchObject({
			data: expect.objectContaining({ kind: "Deleted" }),
		});
		expect(await alive(t)).toEqual([]);
		// A new save is a new id.
		await create(crypto.randomUUID());
		expect(await alive(t)).toHaveLength(1);
	});

	it("keeps each person's ids to themselves", async () => {
		const t = setup();
		const ada = await signUp(t, "ada");
		const bob = await signUp(t, "bob");
		const mine = await (await prepare(ada))(clientId);
		const theirs = await (await prepare(bob))(clientId);
		expect(theirs._id).not.toBe(mine._id);
		await remove(ada, mine._id);
		expect((await (await prepare(bob))(clientId))._id).toBe(theirs._id);
	});

	it("needs no id, but refuses one that isn't a UUID", async () => {
		const t = setup();
		const create = await prepare(await signUp(t, "ada"));
		await create();
		await expect(create("1")).rejects.toThrow(/must be a UUID/);
		expect(await rows(t, "clientCreates")).toEqual([]);
	});
});

it("forgets ids after a month", async () => {
	const t = setup();
	const ada = await signUp(t, "ada");
	for (const { prepare } of kinds) await (await prepare(ada))(clientId);
	expect(await rows(t, "clientCreates")).toHaveLength(3);
	await t.mutation(internal.account.forgetOldCreateIds, {});
	expect(await rows(t, "clientCreates")).toHaveLength(3);
	vi.useFakeTimers({ now: Date.now() + 31 * 24 * 60 * 60 * 1000 });
	await t.mutation(internal.account.forgetOldCreateIds, {});
	vi.useRealTimers();
	expect(await rows(t, "clientCreates")).toEqual([]);
});
