import type { Visibility } from "@gloss/dashboard/utils/audience";

import type { AudienceCounts } from "@/lib/audience-change";

import { intendedVisibility } from "./audience";

const AT_ONCE = 5;

/** Runs `action` on each item, a few at a time. Returns those that failed. */
export async function runForAll<T>(
	items: readonly T[],
	action: (item: T) => Promise<unknown>
): Promise<T[]> {
	const failed: T[] = [];
	const queue = [...items];
	await Promise.all(
		Array.from({ length: AT_ONCE }, async () => {
			for (let item = queue.shift(); item; item = queue.shift()) {
				try {
					await action(item);
				} catch {
					failed.push(item);
				}
			}
		})
	);
	return failed;
}

/** Counts a selection the way the server counts a whole library. */
export function countPages(
	pages: readonly {
		visibility?: Visibility;
		held?: { visibility: Visibility };
		curius?: { state: string };
	}[]
): AudienceCounts {
	const count = (level: Visibility) => {
		const group = pages.filter(
			(page) => (intendedVisibility(page) ?? "public") === level
		);
		return {
			pages: group.length,
			onCurius: group.filter(({ curius }) => curius?.state === "sent").length,
		};
	};
	return {
		private: count("private"),
		friends: count("friends"),
		public: count("public"),
		mayHaveCopies: false,
	};
}
