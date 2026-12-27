import type { Id } from "../../../convex/_generated/dataModel";
import type { Comment } from "../utils/messages";

export function formatRelativeTime(timestamp: number): string {
	const minutes = Math.floor((Date.now() - timestamp) / 60_000);
	if (minutes < 1) return "just now";
	if (minutes < 60) return `${minutes}m ago`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return `${hours}h ago`;
	const days = Math.floor(hours / 24);
	if (days < 30) return `${days}d ago`;
	return new Date(timestamp).toLocaleDateString();
}

export function truncate(text: string, length: number): string {
	return text.length > length
		? `${text.slice(0, length).trimEnd()}\u2026`
		: text;
}

export function getInitials(name: string | null | undefined): string {
	const [first, ...rest] = (name ?? "").trim().split(/\s+/);
	if (!first) return "?";
	const last = rest.at(-1);
	return (last ? `${first[0]}${last[0]}` : first.slice(0, 2)).toUpperCase();
}

export interface CommentThread {
	comment: Comment;
	replies: CommentThread[];
}

/** Nest replies under their parents, oldest first. */
export function buildCommentTree(comments: Comment[]): CommentThread[] {
	const threads = new Map<Id<"comments">, CommentThread>();
	const ordered = comments.toSorted(
		(a, b) => a._creationTime - b._creationTime
	);
	for (const comment of ordered) {
		threads.set(comment._id, { comment, replies: [] });
	}
	const roots: CommentThread[] = [];
	for (const thread of threads.values()) {
		const { parentId } = thread.comment;
		// A reply outlives its deleted parent as a top-level note.
		const parent = parentId && threads.get(parentId);
		(parent ? parent.replies : roots).push(thread);
	}
	return roots;
}
