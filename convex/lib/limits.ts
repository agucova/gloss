import { ConvexError } from "convex/values";

/**
 * Longest values the backend stores, in UTF-16 code units. Text the user wrote
 * is rejected when it is too long; metadata scraped from a page is truncated,
 * since the user can neither see nor fix it.
 */
export const LIMITS = {
	url: 8192,
	highlightText: 20_000,
	selectorPath: 10_000,
	selectorContext: 2000,
	comment: 10_000,
	mentions: 50,
	tagName: 50,
	tagsPerBookmark: 30,
	title: 1000,
	description: 5000,
	name: 80,
	bio: 500,
	website: 500,
	handle: 50,
	apiKeyName: 100,
	apiKeysPerUser: 50,
	searchQuery: 200,
} as const;

/** Reject user-written text that exceeds a limit. */
export function assertMaxLength(
	label: string,
	value: string | undefined,
	max: number
): void {
	if (value !== undefined && value.length > max) {
		throw new ConvexError(
			`${label} is too long (${max.toLocaleString("en-US")} characters at most).`
		);
	}
}

/** Cut scraped metadata down to a limit. */
export function truncate(
	value: string | undefined,
	max: number
): string | undefined {
	return value === undefined ? undefined : value.slice(0, max);
}

/** Coerce a caller-supplied page size into `1..max`. */
export function clampLimit(
	value: number | undefined,
	fallback: number,
	max: number
): number {
	if (value === undefined || !Number.isFinite(value)) return fallback;
	return Math.min(Math.max(Math.floor(value), 1), max);
}
