import { createMemo, createResource, createSignal } from "solid-js";

import type { Audience } from "../../content-ui/audience";
import type { Bookmark, ErrorResponse } from "../../utils/messages";
import type { PageMetadata } from "../../utils/metadata";

import { isErrorResponse, sendMessage } from "../../utils/messages";
import { FAVORITE, READ_LATER, saveRequest } from "./page-audience";

/** The saved state of one page, and the changes a person can make to it. */
export function createBookmark(
	metadata: () => PageMetadata,
	audience: () => Audience | null
) {
	const [error, setError] = createSignal<string | null>(null);
	const [pending, setPending] = createSignal(false);

	const [bookmark, { mutate }] = createResource(
		() => metadata().url,
		async (url): Promise<Bookmark | null> => {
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

	const save = (withTags: string[] = []) =>
		change(() => sendMessage(saveRequest(metadata(), withTags, audience())));

	return {
		loading: () => bookmark.loading,
		saved: () => Boolean(bookmark()),
		/** Where the saved page stands on Curius. */
		curius: () => bookmark()?.curius?.state ?? "none",
		toCurius: () => bookmark()?.toCurius === true,
		visibility: () => bookmark()?.visibility,
		pending,
		error,
		isFavorite,
		isReadLater,
		tags,
		save: () => save(),
		remove() {
			const id = bookmark()?._id;
			if (!id) return;
			return change(async () => {
				const response = await sendMessage({ type: "DELETE_BOOKMARK", id });
				return isErrorResponse(response) ? response : { bookmark: null };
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
