import type { Id } from "../../../convex/_generated/dataModel";
import type { Message, MessageResponse } from "../utils/messages";

import {
	ensureAuth,
	getAuthStatus,
	handleWebSignOut,
	signOut,
	syncSession,
	toErrorResponse,
} from "../background/convex";
import * as curius from "../background/curius";
import * as library from "../background/library";
import { answerInPrivate, keepToOwner } from "../background/private-window";
import { getSettings, syncSettings, updateTheme } from "../background/settings";
import { setToolbarIcon, watchColorScheme } from "../background/toolbar-icon";
import { WEB_URL } from "../utils/env";
import { isAllowedSender } from "../utils/message-policy";
import { openInOrdinaryWindow } from "../utils/ordinary-window";

/** Messages that need no answer and no account. */
type Notice =
	| { type: "COLOR_SCHEME"; dark: boolean }
	| { type: "OPEN_TAB"; url: string };

/** The parts of a sender's tab used here. */
interface SenderTab {
	id?: number;
	title?: string;
	incognito?: boolean;
}

export default defineBackground(() => {
	const origins = {
		extension: browser.runtime.getURL("/").replace(/\/$/, ""),
		web: WEB_URL,
	};

	browser.runtime.onMessage.addListener(
		(message: Message | Notice, sender, sendResponse) => {
			if (message.type === "COLOR_SCHEME") {
				setToolbarIcon(message.dark);
				return;
			}
			if (message.type === "OPEN_TAB") {
				if (/^https?:\/\//i.test(message.url)) {
					// Only for signing in, which has to happen in an ordinary window.
					if (sender.tab?.incognito) void openInOrdinaryWindow(message.url);
					else void browser.tabs.create({ url: message.url });
				}
				return;
			}
			if (!isAllowedSender(message.type, sender, origins)) {
				console.warn(`[Gloss] Refused ${message.type} from another site`);
				sendResponse({ error: "Not allowed" });
				return;
			}
			void answer(message, sender.tab).then(sendResponse);
			// Keeps the channel open for the asynchronous answer.
			return true;
		}
	);

	browser.runtime.onInstalled.addListener(({ reason }) => {
		if (reason === "install") void greetNewInstall();
		// Earlier versions kept a Curius credential here, synced to the browser
		// vendor. Nothing uses it any more.
		void browser.storage.sync.remove("curius.token");
	});

	curius.watchForLogin();
	if (import.meta.env.CHROME) void watchColorScheme();
});

async function answer(
	message: Message,
	senderTab: SenderTab | undefined
): Promise<unknown> {
	try {
		if (senderTab?.incognito) {
			return (
				answerInPrivate(message) ??
				(await handleMessage(keepToOwner(message), senderTab))
			);
		}
		return await handleMessage(message, senderTab);
	} catch (error) {
		return toErrorResponse("do that", error);
	}
}

/** Pages people install from. The welcome page lists what comes next. */
const INSTALLED_FROM = ["/welcome", "/install"];

/**
 * Browsers don't run content scripts in tabs that were already open, so a
 * Gloss tab has to reload before it can hand over its session. Then brings
 * back the one they were setting up in, since the store opened another.
 */
async function greetNewInstall(): Promise<void> {
	const { hostname, protocol } = new URL(WEB_URL);
	const tabs = await browser.tabs.query({ url: `${protocol}//${hostname}/*` });
	// Nothing happens by itself in private windows.
	const glossTabs = tabs.filter(
		({ incognito, url }) => !incognito && url?.startsWith(`${WEB_URL}/`)
	);
	const [setupTab] = glossTabs
		.filter(({ url }) => url && INSTALLED_FROM.includes(new URL(url).pathname))
		.toSorted((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0));
	if (setupTab?.id !== undefined) {
		await browser.tabs.update(setupTab.id, {
			url: `${WEB_URL}/welcome`,
			active: true,
		});
		if (setupTab.windowId !== undefined) {
			await browser.windows.update(setupTab.windowId, { focused: true });
		}
	}
	// A tab may have closed by now, which must not keep the others from loading.
	await Promise.allSettled(
		glossTabs
			.filter((tab) => tab !== setupTab)
			.map(({ id }) => id !== undefined && browser.tabs.reload(id))
	);
	// Development builds start on a fresh profile every time.
	if (glossTabs.length === 0 && import.meta.env.MODE === "production") {
		await browser.tabs.create({ url: `${WEB_URL}/welcome` });
	}
}

async function handleMessage(
	message: Message,
	senderTab: SenderTab | undefined
): Promise<MessageResponse<Message["type"]>> {
	switch (message.type) {
		case "GET_AUTH_STATUS": {
			const { record, reachable } = await getAuthStatus();
			return {
				authenticated: record !== null,
				...(record && {
					user: { _id: record.userId as Id<"users">, name: record.name },
				}),
				...(!reachable && { reason: "unreachable" as const }),
			};
		}
		case "GET_CONVEX_JWT": {
			const result = await ensureAuth(message.forceRefresh);
			if (result.kind === "unreachable") {
				return { error: "Can't reach Gloss", code: "offline" };
			}
			return { token: result.kind === "token" ? result.token : null };
		}
		case "SIGN_OUT":
			await signOut();
			return { success: true };
		case "SYNC_SESSION":
			await syncSession(message.cookie);
			return { success: true };
		case "WEB_SIGNED_OUT":
			await handleWebSignOut();
			return { success: true };

		case "LOAD_HIGHLIGHTS":
			return await library.loadHighlights(message.url);
		case "CREATE_HIGHLIGHT":
			return await library.createHighlight(message, senderTab?.title);
		case "UPDATE_HIGHLIGHT":
			return await library.updateHighlight(message);
		case "DELETE_HIGHLIGHT":
			return await library.deleteHighlight(message.id);
		case "GET_RECENT_HIGHLIGHTS":
			return await library.getRecentHighlights(message.limit);

		case "LOAD_COMMENTS":
			return await library.loadComments(message.highlightId);
		case "CREATE_COMMENT":
			return await library.createComment(message);
		case "UPDATE_COMMENT":
			return await library.updateComment(message);
		case "DELETE_COMMENT":
			return await library.deleteComment(message.id);
		case "SEARCH_FRIENDS":
			return await library.searchFriends(message.query);

		case "GET_PAGE_METADATA":
			return await library.getPageMetadata(message.tabId);
		case "GET_BOOKMARK_STATUS":
			return await library.getBookmarkStatus(message.url);
		case "SAVE_BOOKMARK":
			return await library.saveBookmark(message);
		case "UPDATE_BOOKMARK":
			return await library.updateBookmark(message);
		case "DELETE_BOOKMARK":
			return await library.deleteBookmark(message.id);
		case "GET_USER_TAGS":
			return await library.getUserTags();
		case "TOGGLE_FAVORITE":
			return await library.toggleFavorite(message.id);
		case "TOGGLE_READ_LATER":
			return await library.toggleReadLater(message.id);

		case "GET_USER_SETTINGS":
			return await getSettings();
		case "SYNC_USER_SETTINGS":
			return await syncSettings();
		case "UPDATE_THEME_PREFERENCE":
			return await updateTheme(message.themePreference);

		case "LOAD_CURIUS_BRIDGE":
			return await library.loadCuriusHighlights(message.url);
		case "CURIUS_GET_STATUS":
			// Only the popup asks, as it opens. The homepage refreshes by itself.
			if (!message.fromPrivateWindow) void library.refreshCuriusFriends();
			return await library.getCuriusStatus();
		case "CURIUS_SEEN":
			return { seen: await curius.wasSeen() };
		case "CURIUS_START":
			return await curius.startConnect(
				message.switchAccount ?? false,
				senderTab?.id
			);
		case "CURIUS_CANCEL":
			await curius.endAttempt();
			return { ok: true };
		case "CURIUS_MARK_FIRST_SEND_SHOWN":
			return await library.markFirstSendShown();
		case "CURIUS_SET_SEND_NEW_SAVES":
			return await library.stopSendingSaves();
		case "CURIUS_REMOVE_COPY":
			return await library.removeCuriusCopy(message);
		default:
			message satisfies never;
			return { error: "Unknown message type" };
	}
}
