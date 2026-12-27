import { type Infer, v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";

import {
	internalMutation,
	type MutationCtx,
	type QueryCtx,
} from "./_generated/server";
import { isDevDeployment, isTestEmail } from "./lib/testUsers";

/**
 * A stand-in for curius.app, one per test user, set up through
 * POST /api/_dev/curius. lib/curiusTransport.ts sends every request of a
 * `.test` user here and never to the real site.
 *
 * It answers the way Curius was seen to on 2026-12-27. That repeating an
 * operation id returns the first result is an assumption.
 */

const PAGE_SIZE = 30;
const MAX_REQUESTS = 500;

const bookmarkValidator = v.object({
	url: v.string(),
	title: v.optional(v.string()),
	note: v.optional(v.string()),
	toRead: v.optional(v.boolean()),
	favorite: v.optional(v.boolean()),
	createdAt: v.optional(v.string()),
	/** Null marks one that was deleted. */
	highlights: v.optional(v.array(v.union(v.string(), v.null()))),
	/** Positions in `highlights` that someone commented on. */
	commented: v.optional(v.array(v.number())),
});
const friendHighlightValidator = v.object({
	url: v.string(),
	text: v.string(),
	title: v.optional(v.string()),
	author: v.object({
		id: v.string(),
		name: v.string(),
		handle: v.optional(v.string()),
	}),
});
type Bookmark = Infer<typeof bookmarkValidator>;
type FriendHighlight = Infer<typeof friendHighlightValidator>;

interface Request {
	method: string;
	procedure: string;
	input: Record<string, unknown>;
	status: number;
	result?: unknown;
}

function findFake(ctx: QueryCtx, userId: Id<"users">) {
	return ctx.db
		.query("curiusFakes")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.first();
}

/** Set what is given, keep the rest, and return what has happened so far. */
export const configure = internalMutation({
	args: {
		email: v.string(),
		/** Overrides the deployment's switch for this user. */
		savingToCurius: v.optional(v.boolean()),
		/** Overrides of TIMINGS in lib/curiusSync.ts, in milliseconds. */
		timings: v.optional(v.record(v.string(), v.number())),
		account: v.optional(
			v.object({ id: v.string(), name: v.string(), handle: v.string() })
		),
		library: v.optional(v.array(bookmarkValidator)),
		friendHighlights: v.optional(v.array(friendHighlightValidator)),
		following: v.optional(
			v.array(
				v.object({ id: v.string(), name: v.string(), handle: v.string() })
			)
		),
		/** Answer every request with this status. Null goes back to normal. */
		failWith: v.optional(v.union(v.number(), v.null())),
		/** The same, for writes only. */
		failWritesWith: v.optional(v.union(v.number(), v.null())),
	},
	handler: async (ctx, { email, failWith, failWritesWith, ...rest }) => {
		if (!isDevDeployment() || !isTestEmail(email)) {
			throw new Error("Only for .test users on a development deployment");
		}
		const user = await ctx.db
			.query("users")
			.withIndex("by_email", (q) => q.eq("email", email))
			.first();
		if (!user) throw new Error(`No user with email ${email}`);

		const existing = await findFake(ctx, user._id);
		const id =
			existing?._id ??
			(await ctx.db.insert("curiusFakes", { userId: user._id, requests: [] }));
		// Patching with undefined would erase what wasn't mentioned.
		const given = Object.entries(rest).filter(
			([, value]) => value !== undefined
		);
		await ctx.db.patch(id, Object.fromEntries(given));
		if (failWith !== undefined) {
			await ctx.db.patch(id, { failWith: failWith ?? undefined });
		}
		if (failWritesWith !== undefined) {
			await ctx.db.patch(id, { failWritesWith: failWritesWith ?? undefined });
		}

		const fake = await ctx.db.get(id);
		const requests = (fake?.requests ?? []) as Request[];
		return {
			requests,
			writes: requests.filter((r) => r.method !== "GET"),
			library: (fake?.library ?? []) as Bookmark[],
		};
	},
});

/** Answer one request as Curius would. */
export const respond = internalMutation({
	args: {
		userId: v.id("users"),
		method: v.string(),
		url: v.string(),
		body: v.optional(v.string()),
	},
	handler: async (ctx, { userId, method, url, body }) => {
		const fake = isDevDeployment() ? await findFake(ctx, userId) : null;
		if (!fake?.account) {
			throw new Error("This test user has no stand-in for Curius");
		}
		const { pathname, searchParams } = new URL(url);
		const procedure = pathname.replace("/trpc/", "");
		const text = method === "GET" ? searchParams.get("input") : body;
		const input = JSON.parse(text || "{}") as Record<string, unknown>;

		const requests = fake.requests as Request[];
		let result: unknown;
		const failure =
			fake.failWith ?? (method === "GET" ? undefined : fake.failWritesWith);
		if (!failure) {
			result =
				method === "GET"
					? answerQuery(fake, procedure, input)
					: (findRepeat(requests, input)?.result ??
						(await applyWrite(ctx, fake, procedure, input)));
		}
		const status = failure ?? (result === undefined ? 404 : 200);
		const request: Request = { method, procedure, input, status };
		if (method !== "GET" && result !== undefined) request.result = result;
		await ctx.db.patch(fake._id, {
			requests: [...requests, request].slice(-MAX_REQUESTS),
		});
		return {
			status,
			body: JSON.stringify(
				status === 200
					? { result: { data: result } }
					: { error: { message: "Error" } }
			),
		};
	},
});

/** Ids are positions, which stay put because nothing is ever taken out. */
const linkId = (index: number) => index + 1;
const highlightId = (index: number, position: number) =>
	linkId(index) * 1000 + position;

function describe(bookmark: Bookmark, index: number) {
	const { url, title = null } = bookmark;
	const { createdAt = "2024-01-01T00:00:00.000Z" } = bookmark;
	return {
		id: linkId(index),
		note: bookmark.note ?? null,
		notes: [],
		isFavorite: bookmark.favorite ?? false,
		isToRead: bookmark.toRead ?? false,
		createdAt,
		link: { id: linkId(index), url, title, snippet: null },
		tags: [],
		highlights: (bookmark.highlights ?? []).flatMap((text, position) =>
			text === null
				? []
				: [
						{
							id: highlightId(index, position),
							text,
							createdAt,
							comments: bookmark.commented?.includes(position)
								? [{ text: "A comment" }]
								: [],
						},
					]
		),
	};
}

function answerQuery(
	fake: Doc<"curiusFakes">,
	procedure: string,
	input: Record<string, unknown>
): unknown {
	const library = ((fake.library ?? []) as Bookmark[]).map(describe);
	switch (procedure) {
		case "user.me":
			return { ...fake.account, legacyId: null, bookmarkCount: library.length };
		case "user.following":
			return fake.following ?? [];
		case "bookmark.listAllForSearch":
			return library.map(({ link }) => link);
		case "bookmark.getByUrl":
			return library.find(({ link }) => link.url === input.url) ?? null;
		case "bookmark.listByHandle": {
			const start = Number(input.page ?? 0) * PAGE_SIZE;
			const isToRead = input.filter === "toRead";
			return {
				bookmarks: library
					.filter((bookmark) => bookmark.isToRead === isToRead)
					.slice(start, start + PAGE_SIZE),
			};
		}
		case "highlight.followingRecent":
			return ((fake.friendHighlights ?? []) as FriendHighlight[]).map(
				({ url, text, title = null, author }, index) => ({
					highlight: {
						id: 900_000 + index,
						text,
						contextBefore: null,
						createdAt: new Date().toISOString(),
					},
					user: { ...author, handle: author.handle ?? null },
					link: { url, title },
				})
			);
		default:
			return undefined;
	}
}

const operationId = (input: Record<string, unknown>) =>
	(input.operation as { id?: string } | undefined)?.id;

function findRepeat(requests: Request[], input: Record<string, unknown>) {
	const id = operationId(input);
	return id === undefined
		? undefined
		: requests.find((r) => r.status === 200 && operationId(r.input) === id);
}

async function applyWrite(
	ctx: MutationCtx,
	fake: Doc<"curiusFakes">,
	procedure: string,
	input: Record<string, unknown>
): Promise<unknown> {
	const library = [...((fake.library ?? []) as Bookmark[])];
	const store = () => ctx.db.patch(fake._id, { library });

	if (procedure === "highlight.delete") {
		const id = Number(input.id);
		const index = Math.floor(id / 1000) - 1;
		const position = id % 1000;
		const bookmark = library[index];
		if (typeof bookmark?.highlights?.[position] !== "string") return undefined;
		library[index] = {
			...bookmark,
			highlights: bookmark.highlights.with(position, null),
		};
		await store();
		return {};
	}

	const known = library.findIndex(({ url }) => url === input.url);
	const index = known === -1 ? library.length : known;
	const bookmark = library[index] ?? {
		url: String(input.url),
		title: String(input.title ?? ""),
	};
	if (procedure === "bookmark.create") {
		library[index] = bookmark;
		await store();
		return { link: { id: linkId(index) } };
	}
	if (procedure === "highlight.saveSnippet") {
		const highlights = bookmark.highlights ?? [];
		library[index] = {
			...bookmark,
			highlights: [...highlights, String(input.text)],
		};
		await store();
		return { id: highlightId(index, highlights.length) };
	}
	return undefined;
}
