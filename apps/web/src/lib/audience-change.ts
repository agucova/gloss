import type { Visibility } from "@gloss/dashboard/utils/audience";

/** From widest to narrowest. */
const LEVELS: readonly Visibility[] = ["public", "friends", "private"];

const SEEN_BY: Record<Visibility, string> = {
	public: "by anyone",
	friends: "by your Gloss friends",
	private: "only by you",
};

/** How many pages have each audience, and how many of those are on Curius. */
export type AudienceCounts = Record<
	Visibility,
	{ pages: number; onCurius: number }
> & {
	/** Some pages may have a copy there that nothing recorded. */
	mayHaveCopies: boolean;
};

/** Giving several pages the same audience, in the numbers to ask about. */
export interface AudienceChange {
	to: Visibility;
	/** Only the groups the question names, so no other can be revealed. */
	groups: { audience: Visibility; pages: number }[];
	total: number;
	/** Whether a page being hidden from someone has a copy on Curius. */
	copies: "known" | "possible" | "none";
}

export function planChange(
	counts: AudienceCounts,
	to: Visibility
): AudienceChange {
	const groups = LEVELS.filter(
		(audience) => audience !== to && counts[audience].pages > 0
	).map((audience) => ({ audience, pages: counts[audience].pages }));
	const narrowed = groups.filter(
		({ audience }) => LEVELS.indexOf(audience) < LEVELS.indexOf(to)
	);
	let copies: AudienceChange["copies"] = "none";
	if (narrowed.some(({ audience }) => counts[audience].onCurius > 0)) {
		copies = "known";
	} else if (narrowed.length > 0 && counts.mayHaveCopies) {
		// Pages imported by earlier versions don't say whether they have one.
		copies = "possible";
	}
	return {
		to,
		groups,
		total: groups.reduce((sum, { pages }) => sum + pages, 0),
		copies,
	};
}

const COPIES_LINE: Record<AudienceChange["copies"], string> = {
	known: " Copies already on Curius stay there. You can delete them on Curius.",
	possible:
		" Copies on Curius, if any, stay there. You can delete them on Curius.",
	none: "",
};

/** The question to ask first: what it does, to how many, and what it says now. */
export function describeChange({ to, groups, total, copies }: AudienceChange) {
	const saved = `${total.toLocaleString()} saved ${total === 1 ? "page" : "pages"}`;
	const now =
		groups.length === 1
			? `${total === 1 ? "It's" : "They're"} now seen ${groups.map(({ audience }) => SEEN_BY[audience]).join()}.`
			: `${groups
					.map(({ audience, pages }, index) =>
						index === 0
							? `${pages.toLocaleString()} ${pages === 1 ? "is" : "are"} now seen ${SEEN_BY[audience]}`
							: `${pages.toLocaleString()} ${SEEN_BY[audience]}`
					)
					.join(", and ")}.`;
	const description = now + COPIES_LINE[copies];

	switch (to) {
		case "public":
			return {
				title: `Show ${saved} to everyone?`,
				description,
				confirmLabel: `Show ${pageCount(total)}`,
			};
		case "friends":
			// Can reveal some pages and hide others, so it names the result.
			return {
				title: `Let only your Gloss friends see ${saved}?`,
				description,
				confirmLabel: `Change ${pageCount(total)}`,
			};
		case "private":
			return {
				title: `Make ${saved} visible only to you?`,
				description,
				confirmLabel: `Hide ${pageCount(total)}`,
			};
	}
}

export function pageCount(pages: number) {
	return `${pages.toLocaleString()} ${pages === 1 ? "page" : "pages"}`;
}
