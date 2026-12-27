import type { CuriusBookmark } from "@gloss/curius/schemas";

import { type ImportLink, toImportLink } from "@gloss/curius/library";
import { highlightSchema } from "@gloss/curius/schemas";
import { z } from "zod";

/**
 * Tags and comments on Curius, as seen in a real library on 2026-12-27, and
 * how a saved page is prepared for import.
 */

const id = z.union([z.string(), z.number()]).transform(String);

const tagSchema = z.object({ name: z.string().trim().min(1) });

const commentSchema = z.object({
	id,
	/** Who wrote it. */
	userId: z.string(),
	text: z.string().trim().min(1),
	createdAt: z.string().nullish(),
	parentId: id.nullish(),
});

export interface ImportedComment {
	externalId: string;
	text: string;
	createdAt?: number;
	/** The Curius id of the comment it answers. */
	replyTo?: string;
}

export interface PreparedLink extends Omit<ImportLink, "highlights"> {
	externalId: string;
	tags: string[];
	highlights: (ImportLink["highlights"][number] & {
		comments: ImportedComment[];
	})[];
}

type Reason = "empty" | "comment" | "tag";

/**
 * Shape one saved page for import, and say what has to stay behind.
 *
 * Only the user's own comments come along. Other people never gave Gloss
 * theirs, so those are reported instead: someone about to leave Curius should
 * know that they are there.
 */
export function prepareLink(
	bookmark: CuriusBookmark,
	{ ownerId, isToRead }: { ownerId: string; isToRead: boolean }
): { link: PreparedLink; missing: Reason[]; dropped: number } {
	const missing: Reason[] = [];
	const shaped = toImportLink(bookmark, isToRead);

	const tags: string[] = [];
	for (const value of bookmark.tags) {
		const tag = tagSchema.safeParse(value);
		if (tag.success) tags.push(tag.data.name);
		else missing.push("tag");
	}

	const comments = new Map<string, ImportedComment[]>();
	let imported = 0;
	for (const value of bookmark.highlights) {
		const highlight = highlightSchema.safeParse(value);
		if (!highlight.success) {
			missing.push("empty");
			continue;
		}
		const own: ImportedComment[] = [];
		for (const entry of highlight.data.comments) {
			const comment = commentSchema.safeParse(entry);
			if (!comment.success || comment.data.userId !== ownerId) {
				missing.push("comment");
				continue;
			}
			const { data } = comment;
			const createdAt = Date.parse(data.createdAt ?? "");
			own.push({
				externalId: data.id,
				text: data.text,
				createdAt: Number.isNaN(createdAt) ? undefined : createdAt,
				replyTo: data.parentId ?? undefined,
			});
		}
		imported += own.length;
		// Oldest first, so an answer comes after what it answers.
		own.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
		comments.set(highlight.data.id, own);
	}

	return {
		link: {
			...shaped.link,
			externalId: bookmark.link.id,
			tags,
			highlights: shaped.link.highlights.map((highlight) => ({
				...highlight,
				comments: comments.get(highlight.externalId) ?? [],
			})),
		},
		missing,
		// `toImportLink` counts every tag and comment as left behind.
		dropped: shaped.dropped - tags.length - imported,
	};
}
