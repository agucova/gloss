import { ConvexHttpClient } from "convex/browser";

import { api } from "../../../convex/_generated/api";
import { CONVEX_URL } from "./env";

/** Long enough for a cold start, short enough that a person is still waiting. */
const INTERACTIVE_TIMEOUT_MS = 5000;

/**
 * An HTTP client whose requests always settle. Without a deadline, a request
 * made while the network is dropping packets hangs for minutes.
 */
export function createConvexClient(timeoutMs: number): ConvexHttpClient {
	return new ConvexHttpClient(CONVEX_URL, {
		fetch: ((input: RequestInfo | URL, init?: RequestInit) =>
			fetch(input, {
				...init,
				signal: AbortSignal.timeout(timeoutMs),
			})) as typeof fetch,
	});
}

let convexClient: ConvexHttpClient | null = null;

/**
 * The shared client for one-shot calls from the background worker. No
 * WebSocket: the worker is suspended too often to keep one open.
 */
export function getConvexClient(): ConvexHttpClient {
	convexClient ??= createConvexClient(INTERACTIVE_TIMEOUT_MS);
	return convexClient;
}

export { api };
