import {
	createEffect,
	createMemo,
	createResource,
	createSignal,
	on,
	onCleanup,
} from "solid-js";

import type { Audience } from "../../content-ui/audience";
import type {
	Bookmark,
	ErrorResponse,
	LeftOnCurius,
} from "../../utils/messages";
import type { PageMetadata } from "../../utils/metadata";

import { isErrorResponse, sendMessage } from "../../utils/messages";
import { FAVORITE, READ_LATER, saveRequest } from "./page-audience";

/**
 * How long a page saved in passing is held for its owner alone, and how long a
 * change can still keep any page off Curius. Set by the server.
 */
const GRACE_MS = 30 * 1000;
/** Then it is sent, which takes a moment. */
const SENT_AFTER_MS = 5 * 1000;

/** The saved state of one page, and the changes a person can make to it. */
export function createBookmark(
	metadata: () => PageMetadata,
	audience: () => Audience | null,
	/** Without `lookUp`, it only knows about what is saved from here. */
	{ lookUp }: { lookUp: boolean }
) {
	const [error, setError] = createSignal<string | null>(null);
	const [pending, setPending] = createSignal(false);
	/** Set when deleting the page here left it on Curius. */
	const [leftOnCurius, setLeftOnCurius] = createSignal<LeftOnCurius>(null);

	/** Saved from here just now, so taking it back leaves nothing behind. */
	const [justSaved, setJustSaved] = createSignal(false);
	/** Whether a change now is sure to be in time to keep it off Curius. */
	const [inGrace, setInGrace] = createSignal(false);
	/** The hold the server reported has run out since. */
	const [isHoldOver, setIsHoldOver] = createSignal(false);
	/** Whether what was deleted here had been saved before. */
	const [wasDeleted, setWasDeleted] = createSignal(false);
	/** Its tags when it was deleted here, to save it again as it was. */
	const [deletedTags, setDeletedTags] = createSignal<string[] | null>(null);
	let graceTimer: ReturnType<typeof setTimeout> | undefined;
	onCleanup(() => clearTimeout(graceTimer));

	/** Counted from before the request, so it never promises too much. */
	function startGrace(askedAt: number) {
		clearTimeout(graceTimer);
		setInGrace(true);
		graceTimer = setTimeout(
			() => {
				setInGrace(false);
				graceTimer = setTimeout(refresh, SENT_AFTER_MS);
			},
			askedAt + GRACE_MS - Date.now()
		);
	}

	/** See what became of it, without disturbing anything if that fails. */
	async function refresh() {
		const before = bookmark();
		if (!lookUp || !before || pending()) return;
		const response = await sendMessage({
			type: "GET_BOOKMARK_STATUS",
			url: metadata().url,
		}).catch(() => null);
		if (!response || isErrorResponse(response)) return;
		if (bookmark() === before && !pending()) mutate(response.bookmark);
	}

	const [bookmark, { mutate }] = createResource(
		() => metadata().url,
		async (url): Promise<Bookmark | null> => {
			if (!lookUp) return null;
			const response = await sendMessage({
				type: "GET_BOOKMARK_STATUS",
				url,
			}).catch((): ErrorResponse => ({
				error: "Couldn't check whether this page is saved.",
			}));
			if (isErrorResponse(response)) {
				setError(response.error);
				return null;
			}
			return response.bookmark;
		}
	);

	const heldUntil = createMemo(() => bookmark()?.held?.until);
	createEffect(
		on(heldUntil, (until) => {
			if (until === undefined) return;
			clearTimeout(graceTimer);
			setIsHoldOver(false);
			// This computer's clock may be wrong, but a hold is never longer.
			const left = Math.min(until - Date.now(), GRACE_MS);
			graceTimer = setTimeout(() => {
				setIsHoldOver(true);
				graceTimer = setTimeout(refresh, SENT_AFTER_MS);
			}, left);
		})
	);

	const tagNames = createMemo(
		() => bookmark()?.tags.map((tag) => tag.name) ?? []
	);
	const isFavorite = () => tagNames().includes(FAVORITE);
	const isReadLater = () => tagNames().includes(READ_LATER);
	const tags = createMemo(() =>
		tagNames().filter((name) => name !== FAVORITE && name !== READ_LATER)
	);

	/** Changes run one at a time, so each starts from the previous result. */
	async function change(
		send: () => Promise<{ bookmark?: Bookmark | null } | ErrorResponse>
	) {
		if (pending()) return;
		setPending(true);
		setError(null);
		try {
			const response = await send();
			if (isErrorResponse(response)) {
				setError(response.error);
			} else {
				mutate((response as { bookmark?: Bookmark | null }).bookmark ?? null);
			}
		} catch {
			setError("Something went wrong. Try again.");
		} finally {
			setPending(false);
		}
	}

	const save = (withTags: string[] = [], hold = false) =>
		change(async () => {
			const askedAt = Date.now();
			const tagsToSave = [...new Set([...(deletedTags() ?? []), ...withTags])];
			const response = await sendMessage(
				saveRequest(metadata(), tagsToSave, audience(), hold)
			);
			if (isErrorResponse(response)) return response;
			setDeletedTags(null);
			setWasDeleted(false);
			setJustSaved(!response.alreadySaved);
			if (!response.alreadySaved && !response.bookmark.held) {
				startGrace(askedAt);
			}
			return response;
		});

	return {
		loading: () => bookmark.loading,
		saved: () => Boolean(bookmark()),
		savedAt: () => bookmark()?.savedAt,
		justSaved,
		inGrace,
		/** Seen by its owner alone for now, whatever its audience. */
		isHeld: () => Boolean(bookmark()?.held) && !isHoldOver(),
		wasDeleted,
		/** Saved from here and taken back. */
		wasUndone: () => deletedTags() !== null && !wasDeleted(),
		/** It came from Curius, so Gloss never sends it there. */
		isImported: () => bookmark()?.importSource === "curius",
		/** Where the saved page stands on Curius. */
		curius: () => bookmark()?.curius?.state ?? "none",
		toCurius: () => bookmark()?.toCurius === true,
		/** Asked to be taken off Curius, and until then still public there. */
		isRemoving: () => bookmark()?.curius?.removing === true,
		/** Who sees it, or will once it is no longer held. */
		visibility: () => bookmark()?.held?.visibility ?? bookmark()?.visibility,
		/** Its id, if Gloss put it on Curius and so can take it off. */
		removable: () => {
			const page = bookmark();
			return page?.curius?.state === "sent" && page.curius.createdByGloss
				? page._id
				: null;
		},
		leftOnCurius,
		pending,
		error,
		isFavorite,
		isReadLater,
		tags,
		save: () => save(),
		/** Save because the popup was opened, which may have been an accident. */
		saveInPassing: () => save([], true),
		remove() {
			const id = bookmark()?._id;
			if (!id) return;
			return change(async () => {
				const response = await sendMessage({ type: "DELETE_BOOKMARK", id });
				if (isErrorResponse(response)) return response;
				setLeftOnCurius(response.leftOnCurius);
				setDeletedTags(tagNames());
				setWasDeleted(!justSaved());
				setJustSaved(false);
				return { bookmark: null };
			});
		},
		toggleFavorite() {
			const id = bookmark()?._id;
			if (!id) return save([FAVORITE]);
			return change(() => sendMessage({ type: "TOGGLE_FAVORITE", id }));
		},
		toggleReadLater() {
			const id = bookmark()?._id;
			if (!id) return save([READ_LATER]);
			return change(() => sendMessage({ type: "TOGGLE_READ_LATER", id }));
		},
		setAudience({ visibility, toCurius }: Audience) {
			const id = bookmark()?._id;
			if (!id) return;
			const wasGoing = bookmark()?.toCurius === true;
			return change(async () => {
				const askedAt = Date.now();
				const response = await sendMessage({
					type: "UPDATE_BOOKMARK",
					id,
					visibility,
					toCurius,
				});
				// One already on its way keeps the time it had.
				if (isErrorResponse(response) || response.bookmark.held) {
					return response;
				}
				if (toCurius && !wasGoing) startGrace(askedAt);
				return response;
			});
		},
		keepInGloss() {
			const id = bookmark()?._id;
			if (!id) return;
			return change(() =>
				sendMessage({ type: "UPDATE_BOOKMARK", id, toCurius: false })
			);
		},
		setTags(next: string[]) {
			const id = bookmark()?._id;
			if (!id) return;
			// The server replaces all tags, so keep the two we show as buttons.
			const system = [
				...(isFavorite() ? [FAVORITE] : []),
				...(isReadLater() ? [READ_LATER] : []),
			];
			return change(() =>
				sendMessage({ type: "UPDATE_BOOKMARK", id, tags: [...next, ...system] })
			);
		},
	};
}
