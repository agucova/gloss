import { ConvexError } from "convex/values";

const CONVEX_PREFIX = /^\[CONVEX [^\]]+\]\s*(\[Request ID: [^\]]+\]\s*)?/;
const UNCAUGHT_PREFIX = /^(Server Error\s*)?(Uncaught (\w*Error): )?/;

/**
 * Turn a thrown Convex error into a sentence fit for a toast. Deliberate
 * errors arrive as `ConvexError.data`; anything else is a wrapped stack that
 * production redacts to "Server Error", so it falls back to `fallback`.
 */
export function errorMessage(error: unknown, fallback: string): string {
	if (error instanceof ConvexError) {
		const data = error.data as unknown;
		if (typeof data === "string") return data;
		if (data && typeof data === "object") {
			if ("message" in data && typeof data.message === "string") {
				return data.message;
			}
			if ("kind" in data && data.kind === "RateLimited") {
				return "That's a lot of attempts. Please try again in a little while.";
			}
		}
		return fallback;
	}
	if (!(error instanceof Error)) return fallback;
	const [firstLine = ""] = error.message
		.replace(CONVEX_PREFIX, "")
		.replace(UNCAUGHT_PREFIX, "")
		.split("\n");
	const message = firstLine.replace(/\s+Called by client$/, "").trim();
	return message || fallback;
}
