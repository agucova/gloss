import type { Id } from "../../../convex/_generated/dataModel";
import type { Comment } from "../utils/messages";

/**
 * When someone highlighted or wrote something. Imported items are newer rows
 * than that, so the row's own time only stands in where this is missing.
 */
export function savedTime(item: {
	_creationTime: number;
	savedAt?: number;
}): number {
	return item.savedAt ?? item._creationTime;
}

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

/** Notes in the order they were written, each with the one it answers. */
export function inOrder(
	notes: Comment[]
): { note: Comment; answers: Comment | undefined }[] {
	const byId = new Map<Id<"comments">, Comment>(
		notes.map((note) => [note._id, note])
	);
	return notes
		.toSorted((a, b) => savedTime(a) - savedTime(b))
		.map((note) => ({
			note,
			answers: note.parentId && byId.get(note.parentId),
		}));
}
