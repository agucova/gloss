import type { Id } from "@convex/_generated/dataModel";

import { api } from "@convex/_generated/api";
import { useSyncExternalStore } from "react";
import { toast } from "sonner";

import { convex } from "@/utils/api";

import type { CuriusAccess } from "./on-curius";
import type { LibraryRow, OwnHighlight, SavedPage } from "./types";

import { runForAll } from "./bulk";
import {
	canRemoveCopy,
	deletedMessage,
	deletedWithHighlightsMessage,
	deleteHighlightsLabel,
	pageRemovedMessage,
	STILL_THERE,
	STILL_THERE_WITH_HIGHLIGHTS,
} from "./on-curius";
import { offerRemoval, PAGE_STILL_THERE } from "./remove-copy";

const UNDO_MS = 6000;
/** For a message that also asks something. */
const CHOICE_MS = 10_000;

/** One press of Delete, which Undo takes back as a whole. */
interface Deletion {
	ids: string[];
	commit: () => Promise<void>;
}

/**
 * Items hidden from lists: those waiting out their undo window and those whose
 * deletion is in flight. Held outside React so the undo toast keeps working
 * after the reader moves to another page.
 */
let hidden: ReadonlySet<string> = new Set();
const waiting = new Set<Deletion>();
const listeners = new Set<() => void>();

function setHidden(ids: string[], isHidden: boolean) {
	const next = new Set(hidden);
	for (const id of ids) {
		if (isHidden) next.add(id);
		else next.delete(id);
	}
	hidden = next;
	for (const listener of listeners) listener();
}

async function commit(deletion: Deletion) {
	if (!waiting.delete(deletion)) return;
	await deletion.commit();
	setHidden(deletion.ids, false);
}

interface Choice {
	label: string;
	onChoose: () => void;
}

/**
 * Hides the items at once and deletes them when the message goes, so Undo works
 * for as long as it can be seen. A choice replaces the deletion with another.
 */
function deleteWithUndo(deletion: Deletion, message: string, choice?: Choice) {
	waiting.add(deletion);
	setHidden(deletion.ids, true);
	const end = () => void commit(deletion);
	const undo = {
		label: "Undo",
		onClick: () => {
			if (waiting.delete(deletion)) setHidden(deletion.ids, false);
		},
	};
	toast(message, {
		duration: choice ? CHOICE_MS : UNDO_MS,
		onAutoClose: end,
		onDismiss: end,
		action: undo,
		...(choice && {
			// Both buttons go below the text, which would have no room beside them.
			classNames: {
				toast: "flex-wrap justify-end",
				// Sonner's own styles sit outside layers, so only this beats them.
				content: "basis-full!",
			},
			cancel: {
				label: choice.label,
				onClick: () => {
					if (waiting.delete(deletion)) choice.onChoose();
				},
			},
		}),
	});
}

async function removePage(page: SavedPage, access: CuriusAccess) {
	try {
		const { leftOnCurius } = await convex.mutation(api.bookmarks.remove, {
			id: page._id,
		});
		if (leftOnCurius) {
			offerRemoval(STILL_THERE, leftOnCurius);
		} else if (canRemoveCopy(page, access)) {
			// Gloss could have removed it, were it not for highlights still there.
			toast(STILL_THERE_WITH_HIGHLIGHTS);
		}
	} catch {
		toast.error("Couldn't delete that page. It's back in your list.");
	}
}

export function deleteHighlight(
	highlight: Pick<OwnHighlight, "curius" | "importSource"> & {
		_id: Id<"highlights">;
	},
	access: CuriusAccess
) {
	deleteWithUndo(
		{
			ids: [highlight._id],
			commit: async () => {
				try {
					const { leftOnCurius } = await convex.mutation(
						api.highlights.remove,
						{ id: highlight._id }
					);
					if (leftOnCurius) offerRemoval(PAGE_STILL_THERE, leftOnCurius);
				} catch {
					toast.error(
						"Couldn't delete that highlight. It's back in your list."
					);
				}
			},
		},
		deletedMessage("highlight", highlight, access)
	);
}

/** Deletes a page and keeps its highlights, unless told to delete them too. */
export async function deletePage(
	page: SavedPage,
	{ items, total }: LibraryRow["highlights"],
	access: CuriusAccess
) {
	const highlights = await loadHighlights(page.urlHash, items, total);
	deleteWithUndo(
		{ ids: [page._id], commit: () => removePage(page, access) },
		total > 0
			? pageRemovedMessage(page, total, access)
			: deletedMessage("bookmark", page, access),
		highlights && highlights.length > 0
			? {
					label: deleteHighlightsLabel(highlights, access),
					onChoose: () => deletePageAndHighlights(page, highlights, access),
				}
			: undefined
	);
}

/** All of a page's highlights, or none if they can't be told in full. */
async function loadHighlights(
	urlHash: string,
	items: OwnHighlight[],
	total: number
): Promise<OwnHighlight[] | null> {
	if (total <= items.length) return items;
	try {
		return await convex.query(api.library.pageHighlights, { urlHash });
	} catch {
		return null;
	}
}

function deletePageAndHighlights(
	page: SavedPage,
	highlights: OwnHighlight[],
	access: CuriusAccess
) {
	deleteWithUndo(
		{
			ids: [page._id, ...highlights.map(({ _id }) => _id)],
			commit: async () => {
				// The page last: only then can the server tell if it is left on Curius.
				const failed = await runForAll(highlights, ({ _id }) =>
					convex.mutation(api.highlights.remove, { id: _id })
				);
				if (failed.length > 0) {
					toast.error(
						`Couldn't delete ${failed.length === 1 ? "1 highlight. It's" : `${failed.length} highlights. They're`} back in your list.`
					);
				}
				await removePage(page, access);
			},
		},
		deletedWithHighlightsMessage(highlights, access)
	);
}

// Closing the tab ends the undo window, so send what is still waiting.
window.addEventListener("pagehide", () => {
	for (const deletion of waiting) void commit(deletion);
});

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

export function usePendingDeletes(): ReadonlySet<string> {
	return useSyncExternalStore(subscribe, () => hidden);
}
