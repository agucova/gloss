import type { Message, MessageResponse } from "../utils/messages";

/**
 * Private windows, for people who allow Gloss in them.
 *
 * Nothing about a page is sent from there until the person highlights or saves
 * it, and then it starts out visible only to them. Nor does signing in or out
 * there change the extension's account, which every window shares. Enforced
 * here as well as on the page, so that no surface can forget.
 */

/** The answer to a message that isn't acted on there, or null for others. */
export function answerInPrivate(
	message: Message
): MessageResponse<Message["type"]> | null {
	switch (message.type) {
		case "LOAD_HIGHLIGHTS":
			return { highlights: [], incomplete: false };
		case "LOAD_CURIUS_BRIDGE":
			return { highlights: [] };
		case "GET_BOOKMARK_STATUS":
			return { error: "Gloss doesn't check pages in private windows." };
		// As if done, so that the page doesn't try again.
		case "SYNC_SESSION":
		case "WEB_SIGNED_OUT":
			return { success: true };
		case "CURIUS_START":
			return { error: "private_window" };
		// An attempt under way belongs to an ordinary window.
		case "CURIUS_CANCEL":
			return { ok: true };
		default:
			return null;
	}
}

/** A save as it should be made from a private window. */
export function keepToOwner<T extends Message>(message: T): T {
	if (message.type !== "CREATE_HIGHLIGHT" && message.type !== "SAVE_BOOKMARK") {
		return message;
	}
	if (message.visibility) return message;
	return { ...message, visibility: "private", toCurius: false };
}
