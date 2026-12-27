/**
 * When the user saved something. Imported rows keep the date from the original
 * service, so a freshly imported library doesn't look like it was all saved
 * today. Rows written before the field existed fall back to creation time.
 */
interface Saved {
	_creationTime: number;
	savedAt?: number;
}

export function savedTime(doc: Saved): number {
	return doc.savedAt ?? doc._creationTime;
}

/** Accept a source-provided date only when it is a plausible past moment. */
export function importedDate(value: number | undefined, now: number): number {
	return value !== undefined && value > 0 && value <= now ? value : now;
}

export interface MergedPage<T> {
	page: T[];
	isDone: boolean;
	continueCursor: string;
}

export interface TimeCursor {
	/** Read items saved at or before this time. */
	before: number;
	/** Items at exactly `before` that earlier pages already returned. */
	skip: number;
}

/** Decode a cursor from {@link mergeNewestFirst}; unusable ones start over. */
export function parseTimeCursor(cursor: string | null | undefined): TimeCursor {
	const [before, skip] = (cursor ?? "").split(":").map(Number);
	if (!before || !Number.isFinite(before)) {
		return { before: Number.MAX_SAFE_INTEGER, skip: 0 };
	}
	return { before, skip: skip && skip > 0 ? skip : 0 };
}

/**
 * Lazy newest-first merge over several index ranges.
 *
 * Convex reads query iterators one document at a time, so merging N ranges for
 * a page of M items costs about N + M reads rather than N * M. Sources must be
 * passed in the same order on every page: imported items often share a
 * timestamp, and the cursor counts how many of a tie were already returned.
 */
export async function mergeNewestFirst<T extends Saved>(
	sources: AsyncIterable<T>[],
	limit: number,
	cursor: TimeCursor
): Promise<MergedPage<T>> {
	const iterators = sources.map((s) => s[Symbol.asyncIterator]());
	const heads = await Promise.all(iterators.map((it) => it.next()));

	const pull = async (): Promise<T | null> => {
		let best = -1;
		let bestTime = Number.NEGATIVE_INFINITY;
		for (const [i, head] of heads.entries()) {
			if (head.done) continue;
			const time = savedTime(head.value);
			if (time > bestTime) {
				best = i;
				bestTime = time;
			}
		}
		const head = heads[best];
		const iterator = iterators[best];
		if (!head || head.done || !iterator) return null;
		heads[best] = await iterator.next();
		return head.value;
	};

	const page: T[] = [];
	let { before, skip } = cursor;
	let toSkip = skip;
	while (page.length < limit) {
		const item = await pull();
		if (!item) break;
		const time = savedTime(item);
		if (time === before && toSkip > 0) {
			toSkip--;
			continue;
		}
		page.push(item);
		if (time === before) {
			skip++;
		} else {
			before = time;
			skip = 1;
		}
	}

	const isDone = heads.every((head) => head.done);
	await Promise.all(iterators.map((it) => it.return?.()));
	return { page, isDone, continueCursor: `${before}:${skip}` };
}
