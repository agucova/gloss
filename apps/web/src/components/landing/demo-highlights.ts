/** An invented friend, for the landing page only. */
export const FRIEND = { name: "Ines", color: 0 };

export interface DemoHighlight {
	id: string;
	start: number;
	end: number;
	author: "you" | "friend";
	note?: string;
}

export interface Segment {
	start: number;
	text: string;
	highlight?: DemoHighlight;
}

/** Cut `text` at highlight edges. Expects highlights that do not overlap. */
export function toSegments(
	text: string,
	highlights: DemoHighlight[]
): Segment[] {
	const segments: Segment[] = [];
	let cursor = 0;
	for (const highlight of highlights.toSorted((a, b) => a.start - b.start)) {
		if (highlight.start > cursor) {
			segments.push({
				start: cursor,
				text: text.slice(cursor, highlight.start),
			});
		}
		segments.push({
			start: highlight.start,
			text: text.slice(highlight.start, highlight.end),
			highlight,
		});
		cursor = highlight.end;
	}
	if (cursor < text.length) {
		segments.push({ start: cursor, text: text.slice(cursor) });
	}
	return segments;
}

/** Trim whitespace off a selection; null when nothing new would be marked. */
export function usableRange(
	text: string,
	start: number,
	end: number,
	highlights: DemoHighlight[]
): { start: number; end: number } | null {
	const selected = text.slice(start, end);
	const trimmed = selected.trim();
	if (trimmed.length < 2) return null;
	const from = start + selected.indexOf(trimmed);
	const to = from + trimmed.length;
	const overlaps = highlights.some((h) => from < h.end && to > h.start);
	return overlaps ? null : { start: from, end: to };
}
