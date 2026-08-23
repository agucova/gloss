import { ConvexHttpClient } from "convex/browser";

import { api } from "../../../convex/_generated/api";
import { CONVEX_URL } from "./env";

let convexClient: ConvexHttpClient | null = null;

/**
 * Get or create the Convex HTTP client for the extension.
 * Uses ConvexHttpClient for one-shot queries (no WebSocket needed in background).
 */
export function getConvexClient(): ConvexHttpClient {
	if (!convexClient) {
		convexClient = new ConvexHttpClient(CONVEX_URL);
	}
	return convexClient;
}

export { api };
