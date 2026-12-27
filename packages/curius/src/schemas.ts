/**
 * Shapes returned by Curius' internal tRPC API, observed on 2026-12-27 unless
 * marked unconfirmed.
 *
 * The API is private and changes without notice, so these describe only the
 * fields we use, and treat what we could only see empty as unknown.
 */

import { z } from "zod";

const id = z.union([z.string(), z.number()]).transform(String);
const nullableText = z.string().nullish();

export const accountSchema = z.object({
	id: z.string(),
	/** Probably the numeric id Curius used before its rebuild. Unconfirmed. */
	legacyId: z.number().nullish(),
	name: z.string(),
	handle: z.string(),
	bookmarkCount: z.number().nullish(),
});

const linkSchema = z.object({
	id,
	url: z.string(),
	title: nullableText,
	snippet: nullableText,
});

const libraryHighlightSchema = z.object({
	id,
	text: z.string().min(1),
	createdAt: nullableText,
	comments: z.array(z.unknown()).default([]),
});

export const bookmarkSchema = z.object({
	id,
	note: nullableText,
	notes: z.array(z.unknown()).default([]),
	isFavorite: z.boolean().nullish(),
	isToRead: z.boolean().nullish(),
	createdAt: nullableText,
	link: linkSchema,
	tags: z.array(z.unknown()).default([]),
	// Checked one by one, so a single odd highlight doesn't cost the bookmark.
	highlights: z.array(z.unknown()).default([]),
});

export const highlightSchema = libraryHighlightSchema;

/**
 * `bookmark.getByUrl`, seen live on 2026-12-27. Answers for any page Curius
 * knows, whoever saved it: `bookmark` is the signed-in account's own save, and
 * null if there is none. The whole answer is null for a page nobody saved.
 */
export const knownPageSchema = z
	.object({
		link: z.object({ id }),
		bookmark: z
			.object({
				/** Not the link's id. This one is for deleting. */
				id,
				createdAt: nullableText,
				// What the user may have added. Missing or odd isn't the same as
				// empty: see `isUntouched` in client.ts.
				note: z.unknown().optional(),
				isFavorite: z.unknown().optional(),
				isToRead: z.unknown().optional(),
				tags: z.unknown().optional(),
			})
			.nullable(),
		highlights: z.array(z.unknown()).nullish(),
	})
	.nullish();

export const pageHighlightSchema = z.object({
	id,
	text: z.string(),
	/** Whose it is. The list mixes everyone's. */
	userId: z.string(),
});

/** `bookmark.delete`, seen live on 2026-12-27. */
export const deletedSchema = z.object({ success: z.literal(true) });

/** `bookmark.create`, seen live on 2026-12-27. */
export const createdBookmarkSchema = z.object({ link: z.object({ id }) });

/**
 * `highlight.saveSnippet`, seen live on 2026-12-27. Also saves the page, which
 * stays when the highlight is deleted.
 */
export const createdHighlightSchema = z.object({ id });

export const searchEntrySchema = linkSchema;

export const followingRecentSchema = z.object({
	highlight: z.object({
		id,
		text: z.string().min(1),
		contextBefore: nullableText,
		createdAt: nullableText,
	}),
	user: z.object({ id, name: z.string(), handle: nullableText }),
	link: z.object({ url: z.string(), title: nullableText }),
});

/** An entry of `user.following`. Curius leaves `imageUrl` out for now. */
export const followedUserSchema = z.object({
	id,
	name: z.string(),
	handle: z.string(),
	imageUrl: nullableText,
});

export type CuriusAccount = z.infer<typeof accountSchema>;
export type CuriusBookmark = z.infer<typeof bookmarkSchema>;
export type CuriusSearchEntry = z.infer<typeof searchEntrySchema>;
export type CuriusFriendHighlight = z.infer<typeof followingRecentSchema>;
export type CuriusFollowedUser = z.infer<typeof followedUserSchema>;
