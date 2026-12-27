import type { Id } from "@convex/_generated/dataModel";

import { api } from "@convex/_generated/api";
import { toast } from "sonner";

import { errorMessage } from "@/lib/errors";
import { convex } from "@/utils/api";

type Copy =
	| { highlightId: Id<"highlights"> }
	| { bookmarkId: Id<"bookmarks"> }
	/** A page whose item is gone from Gloss. */
	| { urlHash: string };

const OFFER_MS = 10_000;
export const PAGE_STILL_THERE = "Its page is still on Curius.";

/** Say that something is still on Curius, with a way to remove it there. */
export function offerRemoval(message: string, copy: Copy) {
	toast(message, {
		duration: OFFER_MS,
		action: { label: "Remove it there", onClick: () => void remove(copy) },
	});
}

/** For copies that Gloss didn't make, and so leaves alone. */
export function pointToCurius() {
	toast("This is still on Curius.", {
		duration: OFFER_MS,
		action: {
			label: "Open Curius",
			onClick: () => window.open("https://curius.app", "_blank", "noopener"),
		},
	});
}

async function remove(copy: Copy) {
	try {
		const { leftOnCurius } = await convex.mutation(api.curius.removeCopy, copy);
		// Not "removed": Gloss looks first, and leaves what was added to there.
		toast("Removing it from Curius.");
		if (leftOnCurius) offerRemoval(PAGE_STILL_THERE, leftOnCurius);
	} catch (error) {
		toast.error(errorMessage(error, "Couldn't remove it from Curius."));
	}
}
