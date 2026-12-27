import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

type Item = Doc<"highlights"> | Doc<"bookmarks">;

/**
 * An item as anyone but its owner may see it: without its Curius side, which
 * would lead to the owner's Curius account.
 */
export function withoutCurius<T extends Item>(item: T) {
	return {
		...withoutIds(item),
		importSource: undefined,
		importedAt: undefined,
		importedTags: undefined,
		held: undefined,
		externalId: undefined,
	};
}

/** Ids and origin are for our own bookkeeping, and reach no client. */
function withoutIds<T extends Item>(item: T) {
	return {
		...item,
		curiusLinkId: undefined,
		curiusHighlightId: undefined,
		curiusOrigin: undefined,
		curiusAccount: undefined,
		toCurius: undefined,
	};
}

/**
 * The Curius highlights a user already sees through their own connection.
 * Only for these may someone else's Gloss highlight carry its Curius id, so
 * that clients can tell the two are the same.
 */
export async function loadSeenOnCurius(
	ctx: QueryCtx,
	userId: Id<"users">
): Promise<ReadonlySet<string>> {
	const row = await ctx.db
		.query("curiusActivityCache")
		.withIndex("by_userId_kind", (q) =>
			q.eq("userId", userId).eq("kind", "feed")
		)
		.first();
	const items = (row?.payload ?? []) as { externalId: string }[];
	return new Set(items.map((item) => item.externalId));
}

/** A highlight's Curius id, if the viewer knows it already. */
export function sharedCuriusId(
	h: Doc<"highlights">,
	seen: ReadonlySet<string>
): string | undefined {
	const id = h.curiusHighlightId ?? h.externalId;
	return id && seen.has(id) ? id : undefined;
}

export interface CuriusCopy {
	state: "none" | "waiting" | "sent";
	/** Set once its removal was asked for. Until that is done, it is public. */
	removing?: true;
	/** Whether Gloss made the copy, and so can remove it. */
	createdByGloss: boolean;
}

/**
 * An item as the viewer may see it. Only its owner learns where it stands on
 * Curius: to anyone else that would tell whose Curius account is whose.
 */
export async function presentItem<T extends Item>(
	ctx: QueryCtx | MutationCtx,
	item: T,
	isOwner: boolean
): Promise<
	Partial<T> &
		Omit<T, "importSource" | "importedAt" | "externalId" | "toCurius"> & {
			toCurius?: boolean;
			curius?: CuriusCopy;
		}
> {
	if (!isOwner) return withoutCurius(item);
	return {
		...withoutIds(item),
		toCurius: wantsCopy(item),
		curius: await describeCopy(ctx, item),
	};
}

/** Whether the user asked for a copy, even if the page is still on hold. */
const wantsCopy = (item: Item): boolean =>
	(item.toCurius || ("held" in item && item.held?.toCurius)) ?? false;

async function isPageThere(
	ctx: QueryCtx | MutationCtx,
	{ userId, urlHash }: Item
): Promise<boolean> {
	const page = await ctx.db
		.query("curiusPages")
		.withIndex("by_userId_urlHash", (q) =>
			q.eq("userId", userId).eq("urlHash", urlHash)
		)
		.first();
	return page !== null;
}

async function describeCopy(
	ctx: QueryCtx | MutationCtx,
	item: Item
): Promise<CuriusCopy> {
	const isHighlight = "selector" in item;
	// A highlight takes its page along, whatever audience the page has here.
	const isThere =
		item.curiusOrigin !== undefined ||
		(!isHighlight && (await isPageThere(ctx, item)));
	if (!isThere && !wantsCopy(item)) {
		return { state: "none", createdByGloss: false };
	}
	const jobs = isHighlight
		? await ctx.db
				.query("curiusOutbox")
				.withIndex("by_highlightId", (q) => q.eq("highlightId", item._id))
				.collect()
		: await ctx.db
				.query("curiusOutbox")
				.withIndex("by_bookmarkId", (q) => q.eq("bookmarkId", item._id))
				.collect();
	if (isThere) {
		return {
			state: "sent",
			createdByGloss: item.curiusOrigin !== "curius",
			...(jobs.some((job) => job.kind.startsWith("delete")) && {
				removing: true as const,
			}),
		};
	}
	const isOnHold = "held" in item && item.held !== undefined;
	const state = jobs.length > 0 || isOnHold ? "waiting" : "none";
	return { state, createdByGloss: false };
}
