import type { AnnotationSelector } from "@gloss/anchoring";
import type { FunctionReturnType } from "convex/server";

import type { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import type { BridgeHighlight } from "./curius-bridge";
import type { PageMetadata } from "./metadata";

/** With its `comments`, or null if there are too many to send along. */
export type LoadedHighlight = Extract<
	FunctionReturnType<typeof api.highlights.getByUrl>,
	{ items: unknown }
>["items"][number];
export type Highlight = Omit<LoadedHighlight, "comments">;
export type HighlightDoc = NonNullable<
	FunctionReturnType<typeof api.highlights.create>
>;
export type MyHighlight = FunctionReturnType<
	typeof api.highlights.listMine
>["page"][number];

export type Comment = FunctionReturnType<
	typeof api.comments.getForHighlight
>[number];
export type Mention = Comment["mentions"][number];

export type Bookmark = FunctionReturnType<typeof api.bookmarks.create>;
export type BookmarkStatus = FunctionReturnType<
	typeof api.bookmarks.getByUrl
>["items"][number];
export type Tag = FunctionReturnType<typeof api.bookmarks.listTags>[number];
export type MyBookmark = FunctionReturnType<
	typeof api.bookmarks.list
>["page"][number];

export type Friend = FunctionReturnType<
	typeof api.friendships.searchFriends
>[number];

type ServerSettings = NonNullable<
	FunctionReturnType<typeof api.users.getSettings>
>;
export type UserSettings = Omit<ServerSettings, "curiusSync"> & {
	/** Whether Curius can be reached now; null if not connected. Left out when
	 * that isn't known, which is not the same as "ok". */
	curiusSync?: ServerSettings["curiusSync"];
};

/**
 * Message types for content ↔ background communication.
 */
export type Message =
	| { type: "LOAD_HIGHLIGHTS"; url: string }
	| { type: "LOAD_CURIUS_BRIDGE"; url: string }
	| {
			type: "CREATE_HIGHLIGHT";
			/** Made where the person acts and kept for every retry, so that a
			 * repeat returns the first result instead of a second copy. */
			clientId?: string;
			url: string;
			selector: AnnotationSelector;
			text: string;
			visibility?: "public" | "friends" | "private";
			/** Save it to Curius as well. */
			toCurius?: boolean;
	  }
	| {
			type: "UPDATE_HIGHLIGHT";
			id: Id<"highlights">;
			updates: {
				visibility?: "public" | "friends" | "private";
				toCurius?: boolean;
			};
	  }
	| { type: "DELETE_HIGHLIGHT"; id: Id<"highlights"> }
	| { type: "GET_AUTH_STATUS" }
	| { type: "GET_CONVEX_JWT"; forceRefresh?: boolean }
	| { type: "SIGN_OUT" }
	/** The web app's session, handed over by its page. */
	| { type: "SYNC_SESSION"; cookie: string }
	/** The web app's page saw its session go away. */
	| { type: "WEB_SIGNED_OUT" }
	| { type: "GET_RECENT_HIGHLIGHTS"; limit?: number }
	| { type: "LOAD_COMMENTS"; highlightId: Id<"highlights"> }
	| {
			type: "CREATE_COMMENT";
			clientId?: string;
			highlightId: Id<"highlights">;
			content: string;
			mentions: Id<"users">[];
			parentId?: Id<"comments">;
	  }
	| {
			type: "UPDATE_COMMENT";
			id: Id<"comments">;
			content: string;
			mentions: Id<"users">[];
	  }
	| { type: "DELETE_COMMENT"; id: Id<"comments"> }
	| { type: "SEARCH_FRIENDS"; query: string }
	| { type: "GET_PAGE_METADATA"; tabId?: number }
	| { type: "GET_BOOKMARK_STATUS"; url: string }
	| {
			type: "SAVE_BOOKMARK";
			clientId?: string;
			url: string;
			title?: string;
			favicon?: string;
			ogImage?: string;
			ogDescription?: string;
			siteName?: string;
			tags?: string[];
			/** Left out, the person's setting applies. */
			visibility?: "public" | "friends" | "private";
			/** Required, so that no way of saving can forget to decide. */
			toCurius: boolean;
			/** Saved without being asked: for 30 seconds only its owner sees it. */
			hold?: boolean;
	  }
	| {
			type: "UPDATE_BOOKMARK";
			id: Id<"bookmarks">;
			title?: string;
			description?: string;
			tags?: string[];
			visibility?: "public" | "friends" | "private";
			toCurius?: boolean;
	  }
	| { type: "DELETE_BOOKMARK"; id: Id<"bookmarks"> }
	| { type: "GET_USER_TAGS" }
	| { type: "TOGGLE_FAVORITE"; id: Id<"bookmarks"> }
	| { type: "TOGGLE_READ_LATER"; id: Id<"bookmarks"> }
	| { type: "GET_USER_SETTINGS" }
	| { type: "SYNC_USER_SETTINGS" }
	| {
			type: "UPDATE_THEME_PREFERENCE";
			themePreference: "light" | "dark" | "system";
	  }
	/** From a private window, it doesn't set off a refresh of friends' activity. */
	| { type: "CURIUS_GET_STATUS"; fromPrivateWindow?: boolean }
	/** Has this browser been signed in to Curius? */
	| { type: "CURIUS_SEEN" }
	/** Has to be sent directly from a click. */
	| { type: "CURIUS_START"; switchAccount?: boolean }
	/** Stop waiting for a login. */
	| { type: "CURIUS_CANCEL" }
	/** The note that a save also went to Curius has been seen. */
	| { type: "CURIUS_MARK_FIRST_SEND_SHOWN" }
	/**
	 * Pages may only turn it off. Turning it on makes later saves public on
	 * Curius, so that takes the web app's own settings.
	 */
	| { type: "CURIUS_SET_SEND_NEW_SAVES"; on: false }
	/** Delete from Curius something Gloss put there. */
	| {
			type: "CURIUS_REMOVE_COPY";
			item:
				| { highlightId: Id<"highlights"> }
				| { bookmarkId: Id<"bookmarks"> }
				/** A page nothing in Gloss stands for any more. */
				| { urlHash: string };
	  };

/** A page that is on Curius only because of Gloss, and could be removed. */
export type LeftOnCurius = { urlHash: string } | null;

/** Messages a surface sends to the content script of one tab. */
export type TabMessage =
	| { type: "GET_PAGE_METADATA" }
	| { type: "GET_PAGE_HIGHLIGHTS" }
	| { type: "SCROLL_TO_HIGHLIGHT"; id: string }
	| { type: "SET_SITE_ENABLED"; enabled: boolean };

export interface PageHighlight {
	id: string;
	text: string;
	isOwn: boolean;
	/** False when the text could not be found on the page as it is now. */
	anchored: boolean;
}

interface TabMessageResponseMap {
	GET_PAGE_METADATA: { metadata: PageMetadata };
	/** If `incomplete`, the page may have more than these. */
	GET_PAGE_HIGHLIGHTS: { highlights: PageHighlight[]; incomplete: boolean };
	SCROLL_TO_HIGHLIGHT: { ok: boolean };
	SET_SITE_ENABLED: { ok: boolean };
}

export type TabMessageResponse<T extends TabMessage["type"]> =
	TabMessageResponseMap[T];

export type ErrorCode =
	| "offline"
	| "unauthenticated"
	/** What a retry was for has been deleted since. Don't try again. */
	| "deleted"
	| "unknown";
export interface ErrorResponse {
	error: string;
	code?: ErrorCode;
}

type MessageResponseMap = {
	/** If `incomplete`, the page may have more highlights than these. */
	LOAD_HIGHLIGHTS:
		| { highlights: LoadedHighlight[]; incomplete: boolean }
		| ErrorResponse;
	LOAD_CURIUS_BRIDGE: { highlights: BridgeHighlight[] } | ErrorResponse;
	CREATE_HIGHLIGHT: { highlight: HighlightDoc } | ErrorResponse;
	UPDATE_HIGHLIGHT: { highlight: HighlightDoc } | ErrorResponse;
	DELETE_HIGHLIGHT:
		| { success: boolean; leftOnCurius: LeftOnCurius }
		| ErrorResponse;
	GET_AUTH_STATUS: {
		authenticated: boolean;
		user?: { _id: Id<"users">; name: string };
		/** The server gave no answer; the rest is the last known state. */
		reason?: "unreachable";
	};
	GET_CONVEX_JWT: { token: string | null } | ErrorResponse;
	SIGN_OUT: { success: boolean } | ErrorResponse;
	SYNC_SESSION: { success: boolean } | ErrorResponse;
	WEB_SIGNED_OUT: { success: boolean } | ErrorResponse;
	GET_RECENT_HIGHLIGHTS: { highlights: MyHighlight[] } | ErrorResponse;
	LOAD_COMMENTS: { comments: Comment[] } | ErrorResponse;
	CREATE_COMMENT: { comment: Comment } | ErrorResponse;
	UPDATE_COMMENT: { comment: Comment } | ErrorResponse;
	DELETE_COMMENT: { success: boolean } | ErrorResponse;
	SEARCH_FRIENDS: { friends: Friend[] } | ErrorResponse;
	GET_PAGE_METADATA: { metadata: PageMetadata };
	GET_BOOKMARK_STATUS:
		| { bookmarked: true; bookmark: NonNullable<BookmarkStatus> }
		| { bookmarked: false; bookmark: null }
		| ErrorResponse;
	SAVE_BOOKMARK:
		/** With `alreadySaved`, it was there before, and nothing changed. */
		{ bookmark: Bookmark; alreadySaved: boolean } | ErrorResponse;
	UPDATE_BOOKMARK: { bookmark: Bookmark } | ErrorResponse;
	DELETE_BOOKMARK:
		| { success: boolean; leftOnCurius: LeftOnCurius }
		| ErrorResponse;
	GET_USER_TAGS: { tags: Tag[] } | ErrorResponse;
	TOGGLE_FAVORITE: { favorited: boolean; bookmark: Bookmark } | ErrorResponse;
	TOGGLE_READ_LATER: { toRead: boolean; bookmark: Bookmark } | ErrorResponse;
	GET_USER_SETTINGS: { settings: UserSettings } | ErrorResponse;
	/** `fresh` is false if the server didn't answer and these are older. */
	SYNC_USER_SETTINGS:
		| { settings: UserSettings; fresh: boolean }
		| ErrorResponse;
	UPDATE_THEME_PREFERENCE: { success: boolean } | ErrorResponse;
	CURIUS_GET_STATUS:
		| FunctionReturnType<typeof api.curius.getConnectionStatus>
		| ErrorResponse;
	CURIUS_SEEN: { seen: boolean };
	CURIUS_START:
		| { ok: true; reconnected: boolean }
		/** Curius is open for the user to log in. The rest happens by itself. */
		| { waiting: true }
		| {
				error:
					| "login"
					| "unreachable"
					| "taken"
					| "changed"
					/** Not signed in to Gloss in the extension. */
					| "signed_out"
					/** The extension has one account, and it isn't for those. */
					| "private_window"
					| "failed";
		  };
	CURIUS_CANCEL: { ok: true };
	CURIUS_MARK_FIRST_SEND_SHOWN: { success: boolean } | ErrorResponse;
	CURIUS_SET_SEND_NEW_SAVES: { success: boolean } | ErrorResponse;
	CURIUS_REMOVE_COPY:
		| { success: boolean; leftOnCurius: LeftOnCurius }
		| ErrorResponse;
};

export type MessageResponse<T extends Message["type"]> = MessageResponseMap[T];

/** Messages that only read, and so are safe to send again. */
const READ_ONLY =
	/^(GET|LOAD|SEARCH)_|^CURIUS_(GET_STATUS|SEEN)$|^SYNC_USER_SETTINGS$/;
const MAX_ATTEMPTS = 3;

/**
 * Send a message to the background worker.
 *
 * Browsers may stop the worker while it is answering, which rejects the
 * message. Reads are repeated, since that starts the worker again, and so is
 * anything with a `clientId`, which the server carries out once. Other writes
 * may have gone through already, so those report an error and leave the choice
 * to the person. A read that keeps failing rejects.
 */
export async function sendMessage<T extends Message>(
	message: T
): Promise<MessageResponse<T["type"]>> {
	const readOnly = READ_ONLY.test(message.type);
	const repeatable =
		readOnly || ("clientId" in message && message.clientId !== undefined);
	for (let attempt = 1; ; attempt++) {
		try {
			return await browser.runtime.sendMessage(message);
		} catch (error) {
			if (repeatable && attempt < MAX_ATTEMPTS) continue;
			if (readOnly) throw error;
			return {
				error: "Gloss was interrupted. Check whether that worked.",
				code: "unknown",
			} satisfies ErrorResponse as MessageResponse<T["type"]>;
		}
	}
}

/**
 * Message one tab's content script. Resolves to null when nothing answers:
 * a browser page, or a page opened before Gloss was installed.
 */
export async function sendTabMessage<T extends TabMessage>(
	tabId: number,
	message: T
): Promise<TabMessageResponse<T["type"]> | null> {
	try {
		return (await browser.tabs.sendMessage(tabId, message)) ?? null;
	} catch {
		return null;
	}
}

/**
 * Type guard for checking if a response is an error.
 */
export function isErrorResponse(response: unknown): response is ErrorResponse {
	return (
		typeof response === "object" &&
		response !== null &&
		"error" in response &&
		typeof (response as { error: unknown }).error === "string"
	);
}
