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
	/**
	 * Whether Gloss made the copy and can remove it. Always false for
	 * bookmarks, which Gloss has no way of removing from Curius.
	 */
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
		toCurius: item.toCurius ?? false,
		curius: await describeCopy(ctx, item),
	};
}

async function describeCopy(
	ctx: QueryCtx | MutationCtx,
	item: Item
): Promise<CuriusCopy> {
	const isHighlight = "selector" in item;
	if (item.curiusOrigin) {
		return {
			state: "sent",
			createdByGloss: isHighlight && item.curiusOrigin === "gloss",
		};
	}
	if (!item.toCurius) return { state: "none", createdByGloss: false };
	const job = isHighlight
		? await ctx.db
				.query("curiusOutbox")
				.withIndex("by_highlightId", (q) => q.eq("highlightId", item._id))
				.first()
		: await ctx.db
				.query("curiusOutbox")
				.withIndex("by_bookmarkId", (q) => q.eq("bookmarkId", item._id))
				.first();
	return { state: job ? "waiting" : "none", createdByGloss: false };
}
