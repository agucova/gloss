/**
 * Writes still on their way to the server. A page that reloads right after a
 * change would otherwise read the state from before it. Each write ends within
 * the client's timeout, so waiting for them is bounded.
 */
const pending = new Set<Promise<unknown>>();

export async function trackWrite<T>(write: Promise<T>): Promise<T> {
	pending.add(write);
	try {
		return await write;
	} finally {
		pending.delete(write);
	}
}

/** Wait for the writes that have started, whether or not they succeed. */
export async function writesSettled(): Promise<void> {
	await Promise.allSettled(pending);
}
