import { v } from "convex/values";

/**
 * W3C Web Annotation selector validator used on the `highlights` table.
 *
 * Mirrors `AnnotationSelector` in `packages/anchoring/src/types.ts` — keep
 * the two in sync. The `quote` selector is always present (it's text-based
 * and computable from any selection). `range` and `position` are only
 * captured when the highlight is created in-page; they're absent for
 * highlights imported from external sources (e.g. Curius) that only carry
 * text + context.
 */
export const selectorValidator = v.object({
	range: v.optional(
		v.object({
			type: v.literal("RangeSelector"),
			startContainer: v.string(),
			startOffset: v.number(),
			endContainer: v.string(),
			endOffset: v.number(),
		})
	),
	position: v.optional(
		v.object({
			type: v.literal("TextPositionSelector"),
			start: v.number(),
			end: v.number(),
		})
	),
	quote: v.object({
		type: v.literal("TextQuoteSelector"),
		exact: v.string(),
		prefix: v.string(),
		suffix: v.string(),
	}),
});

/** Who can see something. */
export const visibilityValidator = v.union(
	v.literal("private"),
	v.literal("friends"),
	v.literal("public")
);

/** A run of failed Curius requests. Mirrors `Trouble` in @gloss/curius/health. */
export const curiusTroubleValidator = v.object({
	cause: v.union(
		v.literal("login"),
		v.literal("unreachable"),
		v.literal("changed")
	),
	since: v.number(),
	lastAt: v.number(),
	failures: v.number(),
});

/** Something on Curius that an import couldn't bring over, and why. */
export const missingItemValidator = v.object({
	url: v.string(),
	reason: v.union(
		v.literal("address"),
		v.literal("empty"),
		v.literal("comment"),
		v.literal("tag"),
		// Already in Gloss, where more people see it than the import may show.
		v.literal("audience")
	),
});
