import { useMutation } from "convex/react";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { FriendRequest, SavedPage } from "../types";
import type { Message } from "./use-message";

import { api } from "../../../../convex/_generated/api";

export interface HomeActions {
	markRead: (page: SavedPage) => void;
	markSeen: (commentId: string) => void;
	accept: (request: FriendRequest) => void;
	decline: (request: FriendRequest) => void;
}

/** What can be done from the homepage. The page itself follows the server. */
export function useHomeActions(say: (message: Message) => void): HomeActions {
	const toggleReadLater = useMutation(api.bookmarks.toggleReadLater);
	const markSeen = useMutation(api.feed.markSeen);
	const accept = useMutation(api.friendships.accept);
	const reject = useMutation(api.friendships.reject);

	async function run(
		action: () => Promise<unknown>,
		{ done, failed }: { done?: Message; failed: string }
	) {
		try {
			await action();
			if (done) say(done);
		} catch (error) {
			console.warn(`[Gloss] ${failed}`, error);
			say({ text: failed });
		}
	}

	const togglePage = (page: SavedPage) =>
		toggleReadLater({ id: page._id as Id<"bookmarks"> });

	return {
		markRead: (page) =>
			void run(() => togglePage(page), {
				done: {
					text: "Marked as read.",
					undo: () =>
						void run(() => togglePage(page), {
							failed: "Couldn’t put it back on your list.",
						}),
				},
				failed: "Couldn’t mark it as read.",
			}),
		markSeen: (commentId) =>
			void run(() => markSeen({ commentId: commentId as Id<"comments"> }), {
				failed: "Couldn’t dismiss it.",
			}),
		accept: ({ id, from }) =>
			void run(() => accept({ id: id as Id<"friendships"> }), {
				done: { text: `You and ${from.name} are friends now.` },
				failed: "Couldn’t accept the request.",
			}),
		decline: ({ id }) =>
			void run(() => reject({ id: id as Id<"friendships"> }), {
				done: { text: "Request declined." },
				failed: "Couldn’t decline the request.",
			}),
	};
}
