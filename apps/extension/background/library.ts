/** Highlights, comments and bookmarks: thin wrappers over the Convex API. */

import type { Id } from "../../../convex/_generated/dataModel";
import type {
	ErrorResponse,
	Message,
	MessageResponse,
} from "../utils/messages";

import { api, getConvexClient } from "../utils/api";
import { readAuthRecord } from "../utils/auth-state";
import { toBridgeHighlight } from "../utils/curius-bridge";
import { isErrorResponse, sendTabMessage } from "../utils/messages";
import { lookUpPage } from "../utils/page-lookup";
import { isPrivatePage } from "../utils/private-page";
import { clearSettingsCache } from "../utils/settings-cache";
import { convexCall } from "./convex";
import { finishDeletions, noteDeletion } from "./deletions";
import { trackWrite, writesSettled } from "./pending-writes";

type Of<T extends Message["type"]> = Extract<Message, { type: T }>;

/**
 * Convex queues mutations by default. Here a caller that was told "offline"
 * would then see its write land anyway once the queue drained.
 */
const NOW = { skipQueue: true } as const;

/** `convexCall` for a change, which later reads wait for. */
const convexWrite: typeof convexCall = (operation, fn, options) =>
	trackWrite(convexCall(operation, fn, options));

/** Wrap a successful result, passing an error through unchanged. */
function shape<T, R>(
	result: T | ErrorResponse,
	wrap: (value: T) => R
): R | ErrorResponse {
	return isErrorResponse(result) ? result : wrap(result as T);
}

// ─── Highlights ─────────────────────────────────────

export async function loadHighlights(
	url: string
): Promise<MessageResponse<"LOAD_HIGHLIGHTS">> {
	// Signed out, Gloss has nothing to do on a page, so it asks nothing.
	const user = await readAuthRecord();
	if (isPrivatePage(url) || !user) return { highlights: [], incomplete: false };
	await changesSettled(user.userId);
	const page = await lookUpPage(url);
	return await convexCall("load highlights", async () => {
		const answer = await getConvexClient().query(
			api.highlights.getByUrl,
			page.args
		);
		// The server still answers older versions with a plain list.
		if (Array.isArray(answer)) throw new Error("Unexpected answer");
		const { items, incomplete } = page.pick(answer);
		return { highlights: items, incomplete };
	});
}

export async function createHighlight(
	{
		clientId,
		url,
		selector,
		text,
		visibility,
		toCurius,
	}: Of<"CREATE_HIGHLIGHT">,
	title: string | undefined
) {
	const result = await convexWrite("save the highlight", () =>
		getConvexClient().mutation(
			api.highlights.create,
			{
				clientId,
				url,
				title,
				selector,
				text,
				visibility,
				toCurius: toCurius ?? false,
			},
			NOW
		)
	);
	return shape(result, (highlight) => ({ highlight }));
}

export async function updateHighlight({ id, updates }: Of<"UPDATE_HIGHLIGHT">) {
	const result = await convexWrite("update the highlight", () =>
		getConvexClient().mutation(
			api.highlights.update,
			{ id, visibility: updates.visibility, toCurius: updates.toCurius },
			NOW
		)
	);
	return shape(result, (highlight) => ({ highlight }));
}

export async function deleteHighlight(id: Id<"highlights">) {
	return await trackWrite(removeHighlight(id));
}

async function removeHighlight(id: Id<"highlights">) {
	const userId = (await readAuthRecord())?.userId ?? "";
	const result = await noteDeletion(id, userId, () => sendDeletion(id));
	return shape(result, () => ({ success: true }));
}

const sendDeletion = (id: Id<"highlights">) =>
	convexCall("delete the highlight", () =>
		getConvexClient().mutation(api.highlights.remove, { id }, NOW)
	);

/** What a page may be told about its highlights has to include every change. */
async function changesSettled(userId: string): Promise<void> {
	await writesSettled();
	await finishDeletions(userId, async (id) => {
		const result = await sendDeletion(id as Id<"highlights">);
		if (!isErrorResponse(result)) return "done";
		return result.code === "offline" ? "offline" : "refused";
	});
}

export async function getRecentHighlights(limit = 5) {
	const result = await convexCall("load your highlights", () =>
		getConvexClient().query(api.highlights.listMine, {
			paginationOpts: { numItems: limit, cursor: null },
		})
	);
	return shape(result, ({ page }) => ({ highlights: page }));
}

// ─── Comments ───────────────────────────────────────

export async function loadComments(highlightId: Id<"highlights">) {
	await writesSettled();
	const result = await convexCall(
		"load comments",
		() =>
			getConvexClient().query(api.comments.getForHighlight, { highlightId }),
		{ requireAuth: false }
	);
	return shape(result, (comments) => ({ comments }));
}

export async function createComment(message: Of<"CREATE_COMMENT">) {
	const result = await convexWrite("add the comment", () =>
		getConvexClient().mutation(
			api.comments.create,
			{
				clientId: message.clientId,
				highlightId: message.highlightId,
				content: message.content,
				mentionedUserIds: message.mentions,
				parentId: message.parentId,
			},
			NOW
		)
	);
	return shape(result, (comment) => ({ comment }));
}

export async function updateComment(message: Of<"UPDATE_COMMENT">) {
	const result = await convexWrite("update the comment", () =>
		getConvexClient().mutation(
			api.comments.update,
			{
				id: message.id,
				content: message.content,
				mentionedUserIds: message.mentions,
			},
			NOW
		)
	);
	return shape(result, (comment) => ({ comment }));
}

export async function deleteComment(id: Id<"comments">) {
	const result = await convexWrite("delete the comment", () =>
		getConvexClient().mutation(api.comments.remove, { id }, NOW)
	);
	return shape(result, () => ({ success: true }));
}

export async function searchFriends(query: string) {
	const result = await convexCall("search your friends", () =>
		getConvexClient().query(api.friendships.searchFriends, { q: query })
	);
	return shape(result, (friends) => ({ friends }));
}

// ─── Bookmarks ──────────────────────────────────────

async function findTab(tabId?: number) {
	try {
		if (tabId !== undefined) return await browser.tabs.get(tabId);
		const [active] = await browser.tabs.query({
			active: true,
			currentWindow: true,
		});
		return active;
	} catch {
		// Closed meanwhile.
		return undefined;
	}
}

export async function getPageMetadata(
	tabId?: number
): Promise<MessageResponse<"GET_PAGE_METADATA">> {
	const tab = await findTab(tabId);
	const response =
		tab?.id === undefined
			? null
			: await sendTabMessage(tab.id, { type: "GET_PAGE_METADATA" });
	return (
		response ?? {
			metadata: {
				title: tab?.title ?? "",
				url: tab?.url ?? "",
				favicon: tab?.favIconUrl ?? null,
				ogImage: null,
				ogDescription: null,
				siteName: null,
			},
		}
	);
}

export async function getBookmarkStatus(
	url: string
): Promise<MessageResponse<"GET_BOOKMARK_STATUS">> {
	await writesSettled();
	const result = await convexCall("check this page", () => findBookmark(url));
	if (isErrorResponse(result)) return result;
	const { bookmark, incomplete } = result;
	if (bookmark) return { bookmarked: true, bookmark };
	// Better no answer than telling someone a page they saved isn't.
	return incomplete
		? { error: "Couldn't check whether this page is saved." }
		: { bookmarked: false, bookmark: null };
}

async function findBookmark(url: string) {
	const page = await lookUpPage(url);
	const answer = await getConvexClient().query(
		api.bookmarks.getByUrl,
		page.args
	);
	const { items, incomplete } = page.pick(answer);
	return { bookmark: items[0], incomplete };
}

export async function saveBookmark({
	type: _type,
	...bookmark
}: Of<"SAVE_BOOKMARK">): Promise<MessageResponse<"SAVE_BOOKMARK">> {
	const result = await convexWrite("save the page", async () => {
		const client = getConvexClient();
		try {
			return await client.mutation(api.bookmarks.create, bookmark, NOW);
		} catch (error) {
			// Saved meanwhile from another tab or device: that is what was asked
			// for, so answer with the existing bookmark.
			const { bookmark: existing } = await findBookmark(bookmark.url);
			if (existing) return existing;
			throw error;
		}
	});
	return shape(result, (saved) => ({ bookmark: saved }));
}

export async function updateBookmark({
	type: _type,
	...changes
}: Of<"UPDATE_BOOKMARK">) {
	const result = await convexWrite("update the page", () =>
		getConvexClient().mutation(api.bookmarks.update, changes, NOW)
	);
	return shape(result, (bookmark) => ({ bookmark }));
}

export async function deleteBookmark(id: Id<"bookmarks">) {
	const result = await convexWrite("remove the page", () =>
		getConvexClient().mutation(api.bookmarks.remove, { id }, NOW)
	);
	return shape(result, () => ({ success: true }));
}

export async function getUserTags() {
	const result = await convexCall("load your tags", () =>
		getConvexClient().query(api.bookmarks.listTags, {})
	);
	return shape(result, (tags) => ({ tags }));
}

export async function toggleFavorite(id: Id<"bookmarks">) {
	return await convexWrite("update favorites", () =>
		getConvexClient().mutation(api.bookmarks.toggleFavorite, { id }, NOW)
	);
}

export async function toggleReadLater(id: Id<"bookmarks">) {
	return await convexWrite("update read later", () =>
		getConvexClient().mutation(api.bookmarks.toggleReadLater, { id }, NOW)
	);
}

/** What people the user follows on Curius highlighted on this page. */
export async function loadCuriusHighlights(
	url: string
): Promise<MessageResponse<"LOAD_CURIUS_BRIDGE">> {
	if (isPrivatePage(url) || !(await readAuthRecord())) {
		return { highlights: [] };
	}
	const page = await lookUpPage(url);
	return await convexCall("load highlights from Curius", async () => {
		const answer = await getConvexClient().query(
			api.curius.pageHighlights,
			page.args
		);
		const { items } = page.pick(answer);
		return { highlights: items.map((h) => toBridgeHighlight(url, h)) };
	});
}

/** Have the server update friends' activity from Curius, if it is old. */
export async function refreshCuriusFriends(): Promise<void> {
	if (!(await readAuthRecord())) return;
	await convexCall("refresh friends from Curius", () =>
		getConvexClient().mutation(api.curius.refreshFriends, {}, NOW)
	);
}

export async function getCuriusStatus(): Promise<
	MessageResponse<"CURIUS_GET_STATUS">
> {
	return await convexCall("load the Curius status", () =>
		getConvexClient().query(api.curius.getConnectionStatus, {})
	);
}

export async function removeCuriusCopy({ item }: Of<"CURIUS_REMOVE_COPY">) {
	const result = await convexWrite("remove it from Curius", () =>
		getConvexClient().mutation(api.curius.removeCopy, item, NOW)
	);
	return isErrorResponse(result) ? result : { success: true };
}

export async function markFirstSendShown() {
	const result = await convexWrite("save that", () =>
		getConvexClient().mutation(api.curius.markFirstSendShown, {}, NOW)
	);
	if (isErrorResponse(result)) return result;
	await clearSettingsCache();
	return { success: true };
}

/** Stop sending new saves to Curius. */
export async function stopSendingSaves() {
	const result = await convexWrite("change that", () =>
		getConvexClient().mutation(api.curius.setSendNewSaves, { on: false }, NOW)
	);
	if (isErrorResponse(result)) return result;
	await clearSettingsCache();
	return { success: true };
}
