import { listTags } from "./api-client.js";
import { getConfigError } from "./config.js";

const ENTITY_TYPES = ["highlight", "bookmark", "comment"] as const;

export const OUTPUT_FORMATS = ["json", "table", "csv", "markdown"] as const;

/** Parse a comma-separated list of entity types, rejecting unknown ones. */
export function parseTypes(input: string): string[] {
	const types = input
		.split(",")
		.map((type) => type.trim())
		.filter(Boolean);
	const unknown = types.filter(
		(type) => !(ENTITY_TYPES as readonly string[]).includes(type)
	);
	if (types.length === 0 || unknown.length > 0) {
		throw new Error(
			`Unknown type "${unknown.join(", ") || input}". Use ${ENTITY_TYPES.join(", ")}.`
		);
	}
	return types;
}

/** Validate a date filter. The API ignores dates it cannot read. */
export function parseDate(input: string): string {
	if (Number.isNaN(Date.parse(input))) {
		throw new Error(`"${input}" is not a date. Use ISO 8601, e.g. 2026-01-31.`);
	}
	return input;
}

export function parseLimit(input: string): number {
	const limit = Number(input);
	if (!Number.isInteger(limit) || limit < 1) {
		throw new Error(`"${input}" is not a positive whole number.`);
	}
	return limit;
}

/**
 * Turn a tag name into the filters the search API understands. Only bookmarks
 * carry tags, so a tag filter also narrows the results to bookmarks.
 */
export async function resolveTagFilter(
	tagName: string,
	types: string[] | undefined
): Promise<{ tagId: string; types: string[] }> {
	if (types && !types.includes("bookmark")) {
		throw new Error("Only bookmarks have tags; drop the type filter.");
	}
	const wanted = tagName.trim().toLowerCase();
	const { tags } = await listTags();
	const tag = tags.find((candidate) => candidate.name === wanted);
	if (!tag) {
		throw new Error(`You have no tag named "${tagName}".`);
	}
	return { tagId: tag.id, types: ["bookmark"] };
}

/** Describe an error for the terminal, including the cause `fetch` hides. */
export function describeError(error: unknown): string {
	const configError = getConfigError();
	if (configError) return configError;
	return error instanceof Error ? error.message : "Unknown error";
}
