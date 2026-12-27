/**
 * Deletions that are not known to have finished.
 *
 * `pending-writes.ts` makes lookups wait for changes in progress, but it
 * forgets them if the browser stops the worker. Each deletion is therefore
 * noted in session storage first. A restarted worker finishes what it finds
 * there before it answers a lookup, so a page never shows a highlight whose
 * deletion was lost, and shows it again if the deletion was refused.
 */

const PREFIX = "gloss.deleting.";

/** Deletions this worker is carrying out itself. */
const underWay = new Set<string>();

type Outcome = "done" | "refused" | "offline";

/** Note a deletion for as long as it runs. */
export async function noteDeletion<T>(
	id: string,
	userId: string,
	run: () => Promise<T>
): Promise<T> {
	const key = PREFIX + id;
	underWay.add(key);
	try {
		await browser.storage.session.set({ [key]: userId });
		return await run();
	} finally {
		// Whoever asked is told about a failure, and can try again.
		await browser.storage.session.remove(key);
		underWay.delete(key);
	}
}

/** Finish the deletions a stopped worker left behind. */
export async function finishDeletions(
	userId: string,
	run: (id: string) => Promise<Outcome>
): Promise<void> {
	const stored = await browser.storage.session.get(null);
	const left = Object.keys(stored).filter(
		(key) => key.startsWith(PREFIX) && !underWay.has(key)
	);
	await Promise.all(
		left.map(async (key) => {
			// Another account's highlight is not ours to delete.
			const outcome =
				stored[key] === userId
					? await run(key.slice(PREFIX.length))
					: "refused";
			if (outcome !== "offline") await browser.storage.session.remove(key);
		})
	);
}
