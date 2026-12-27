/**
 * Asking the server about a page without saying which page it is.
 *
 * Only the start of the page's hash is sent. A great many addresses share it,
 * so the server answers with everything it has under that prefix, and the
 * right entries are picked out here. Only the background does this: a page
 * must never receive entries that belong to other pages.
 */

import { hashPage } from "./url";

/** The server accepts exactly this many characters. */
const PREFIX_LENGTH = 4;

export interface PageLookup {
	/** All the server may be told. */
	args: { urlHashPrefix: string };
	/** Keep what belongs to the page itself. */
	pick: <T extends { urlHash: string }>(answer: {
		items: T[];
		truncated: boolean;
	}) => {
		items: T[];
		/** The server left entries out, and ours may be among them. */
		incomplete: boolean;
	};
}

export async function lookUpPage(url: string): Promise<PageLookup> {
	const urlHash = await hashPage(url);
	return {
		args: { urlHashPrefix: urlHash.slice(0, PREFIX_LENGTH) },
		pick: ({ items, truncated }) => ({
			items: items.filter((item) => item.urlHash === urlHash),
			incomplete: truncated,
		}),
	};
}
