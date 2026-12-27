import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

import { canSeeBookmark } from "./audience";
import { getFriendIds, publicUser } from "./friends";
import { savedTime } from "./recency";

/*
 * What the reader's friends marked on pages the reader has. Reading per friend
 * keeps this independent of how popular a page is with everyone else.
 */

/** Convex allows about 4,000 reads per query; the caller needs some too. */
const MAX_READS = 1000;
const MAX_PER_FRIEND = 50;

export interface FriendMarks {
	/** Friends who marked the page, or saved it if asked for, newest first. */
	people: ReturnType<typeof publicUser>[];
	/** The passage most friends marked, or null if none did. */
	passage: { text: string; user: ReturnType<typeof publicUser> } | null;
	/** How many highlights friends have there. */
	total: number;
}

/**
 * Friends' marks for each page the reader may see. With many friends the last
 * pages are left out of the map, which callers have to tell from "nobody".
 */
export async function loadFriendMarks(
	ctx: QueryCtx,
	userId: Id<"users">,
	urlHashes: string[],
	{ withSaves }: { withSaves: boolean }
): Promise<Map<string, FriendMarks>> {
	const ids = await getFriendIds(ctx, userId);
	const friends = (await Promise.all(ids.map((id) => ctx.db.get(id)))).filter(
		(f) => f !== null
	);
	const readsPerPage = Math.max(1, friends.length * (withSaves ? 2 : 1));
	const covered = urlHashes.slice(0, Math.floor(MAX_READS / readsPerPage));
	return new Map(
		await Promise.all(
			covered.map(
				async (urlHash) =>
					[urlHash, await marksOn(ctx, friends, urlHash, withSaves)] as const
			)
		)
	);
}

async function marksOn(
	ctx: QueryCtx,
	friends: Doc<"users">[],
	urlHash: string,
	withSaves: boolean
): Promise<FriendMarks> {
	const found = await Promise.all(
		friends.map(async (friend) => {
			const highlights = await ctx.db
				.query("highlights")
				.withIndex("by_userId_urlHash", (q) =>
					q.eq("userId", friend._id).eq("urlHash", urlHash)
				)
				.filter((q) => q.neq(q.field("visibility"), "private"))
				.take(MAX_PER_FRIEND);
			const saved = withSaves
				? await ctx.db
						.query("bookmarks")
						.withIndex("by_userId_urlHash", (q) =>
							q.eq("userId", friend._id).eq("urlHash", urlHash)
						)
						.first()
				: null;
			const times = highlights.map(savedTime);
			if (saved && canSeeBookmark(saved, friend, "friend")) {
				times.push(savedTime(saved));
			}
			return { friend, highlights, latest: Math.max(0, ...times) };
		})
	);
	const highlights = found.flatMap((f) => f.highlights);
	const best = mostShared(highlights);
	const author = best && friends.find((f) => f._id === best.userId);
	return {
		people: found
			.filter((f) => f.latest > 0)
			.toSorted((a, b) => b.latest - a.latest)
			.map((f) => publicUser(f.friend)),
		passage: author ? { text: best.text, user: publicUser(author) } : null,
		total: highlights.length,
	};
}

const plain = (text: string) =>
	text.toLowerCase().replaceAll(/\s+/g, " ").trim();

/** Whether two people marked the same thing, give or take a few words. */
function isSamePassage(a: string, b: string): boolean {
	const [short, long] = a.length < b.length ? [a, b] : [b, a];
	return short.length * 2 >= long.length && long.includes(short);
}

/** The highlight whose passage most people marked; the newest of several. */
export function mostShared(
	highlights: Doc<"highlights">[]
): Doc<"highlights"> | null {
	const marked = highlights.map((h) => ({ by: h.userId, text: plain(h.text) }));
	let best: { highlight: Doc<"highlights">; people: number } | null = null;
	for (const highlight of highlights) {
		const text = plain(highlight.text);
		const people = new Set(
			marked.filter((m) => isSamePassage(text, m.text)).map((m) => m.by)
		).size;
		const isBetter =
			!best ||
			people > best.people ||
			(people === best.people &&
				savedTime(highlight) > savedTime(best.highlight));
		if (isBetter) best = { highlight, people };
	}
	return best?.highlight ?? null;
}
