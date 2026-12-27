import type { PageGroup } from "./group-by-page";

const WEEK = 7 * 24 * 60 * 60 * 1000;
const MAX_RECENT = 9;
/** Below this many pages this week, older ones fill the space. */
const ENOUGH = 4;

export interface RankedPages {
	/** The page most friends marked this week, if more than one did. */
	lead: PageGroup | undefined;
	recent: PageGroup[];
	earlier: PageGroup[];
}

function byPeople(a: PageGroup, b: PageGroup): number {
	return (
		b.markers.length - a.markers.length ||
		b.savers.length - a.savers.length ||
		b.time - a.time
	);
}

/**
 * One friend marking something is no reason to put it above everything else,
 * so then nothing leads and pages stay in order of time.
 */
export function rankPages(
	pages: readonly PageGroup[],
	now: number
): RankedPages {
	const isRecent = (page: PageGroup) => now - page.time < WEEK;
	const recent = pages.filter(isRecent);
	const lead = recent
		.filter(({ markers, savers }) => markers.length + savers.length > 1)
		.toSorted(byPeople)[0];
	return {
		lead,
		recent: recent
			.filter((page) => page !== lead)
			.slice(0, lead ? MAX_RECENT - 1 : MAX_RECENT),
		earlier:
			recent.length < ENOUGH
				? pages.filter((page) => !isRecent(page)).slice(0, ENOUGH)
				: [],
	};
}
