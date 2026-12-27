/**
 * Reactive state shared by the in-page UI.
 */

import { createSignal } from "solid-js";

import type { Id } from "../../../convex/_generated/dataModel";
import type { Comment, UserSettings } from "../utils/messages";
import type { IndicatorCorner } from "./domain-settings";
import type { Box } from "./geometry";
import type { PageSelection } from "./selection";

export interface ToastAction {
	label: string;
	run: () => void;
}

export interface Toast {
	message: string;
	actions: ToastAction[];
	/** Stay until acted on; otherwise the toast leaves by itself. */
	sticky?: boolean;
	durationMs?: number;
}

export interface OpenPanel {
	highlightId: string;
	/** Which line of the highlight the panel sits beside. */
	line: number;
	focusInput: boolean;
}

export interface Draft {
	text: string;
	mentions: Map<string, Id<"users">>;
}

export const [currentUserId, setCurrentUserId] =
	createSignal<Id<"users"> | null>(null);
export const [userSettings, setUserSettings] =
	createSignal<UserSettings | null>(null);
export const [selection, setSelection] = createSignal<PageSelection | null>(
	null
);
export const [panel, setPanel] = createSignal<OpenPanel | null>(null);
/** Where the open thread is, so that nothing is drawn half under it. */
export const [panelBox, setPanelBox] = createSignal<Box | null>(null);
export const [toast, setToast] = createSignal<Toast | null>(null);
export const [notesVisible, setNotesVisible] = createSignal(false);
export const [corner, setCorner] = createSignal<IndicatorCorner>("top-right");
export const [listOpen, setListOpen] = createSignal(false);

/**
 * Notes by highlight. Replaced, never mutated. Null means there were too many
 * to send along; asking for them would tell the server which page this is, so
 * that waits until someone opens the thread.
 */
export const [comments, setComments] = createSignal<
	ReadonlyMap<string, Comment[] | null>
>(new Map());
/** Whether the page may have highlights that were not loaded. */
export const [incomplete, setIncomplete] = createSignal(false);

/** Bumped when highlights are placed, moved, changed or removed. */
export const [placements, setPlacements] = createSignal(0);
/** Bumped at most once a frame while the page scrolls or changes size. */
export const [viewport, setViewport] = createSignal(0);

/** Colors of the people on this page other than the reader. */
export const [people, setPeople] = createSignal<
	ReadonlyMap<string | undefined, number>
>(new Map());

/** Whether the reader last used the keyboard rather than a pointer. */
export const [byKeyboard, setByKeyboard] = createSignal(false);

/** Unsent notes, kept while their panel is closed. */
export const drafts = new Map<string, Draft>();

export function updateComments(
	highlightId: string,
	update: (current: Comment[]) => Comment[]
): void {
	setComments((all) =>
		new Map(all).set(highlightId, update(all.get(highlightId) ?? []))
	);
}
