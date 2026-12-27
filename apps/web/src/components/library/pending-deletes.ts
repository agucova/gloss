import type { Id } from "@convex/_generated/dataModel";

import { api } from "@convex/_generated/api";
import { useSyncExternalStore } from "react";
import { toast } from "sonner";

import { convex } from "@/utils/api";

const UNDO_MS = 6000;

type Item =
	| { kind: "bookmark"; id: Id<"bookmarks"> }
	| { kind: "highlight"; id: Id<"highlights"> };

/**
 * Items hidden from lists: those waiting out their undo window and those whose
 * deletion is in flight. Held outside React so the undo toast keeps working
 * after the reader moves to another page.
 */
let hidden: ReadonlySet<string> = new Set();
const waiting = new Map<string, { item: Item; timer: number }>();
const listeners = new Set<() => void>();

function setHidden(id: string, isHidden: boolean) {
	const next = new Set(hidden);
	if (isHidden) next.add(id);
	else next.delete(id);
	hidden = next;
	for (const listener of listeners) listener();
}

async function commit(item: Item) {
	waiting.delete(item.id);
	try {
		if (item.kind === "bookmark") {
			await convex.mutation(api.bookmarks.remove, { id: item.id });
		} else {
			await convex.mutation(api.highlights.remove, { id: item.id });
		}
	} catch {
		toast.error(`Couldn't delete that ${item.kind}. It's back in your list.`);
	}
	setHidden(item.id, false);
}

export function deleteWithUndo(item: Item, message: string) {
	if (waiting.has(item.id)) return;
	setHidden(item.id, true);
	const timer = window.setTimeout(() => void commit(item), UNDO_MS);
	waiting.set(item.id, { item, timer });

	toast(message, {
		duration: UNDO_MS,
		action: {
			label: "Undo",
			onClick: () => {
				if (!waiting.delete(item.id)) return;
				window.clearTimeout(timer);
				setHidden(item.id, false);
			},
		},
	});
}

// Closing the tab ends the undo window, so send what is still waiting.
window.addEventListener("pagehide", () => {
	for (const { item, timer } of waiting.values()) {
		window.clearTimeout(timer);
		void commit(item);
	}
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
