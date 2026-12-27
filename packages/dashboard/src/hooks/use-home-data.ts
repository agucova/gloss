import type { FunctionReturnType } from "convex/server";

import { useMutation, useQuery } from "convex/react";
import { useEffect, useMemo } from "react";

import type { HomeData, Person, StreamItem } from "../types";

import { api } from "../../../../convex/_generated/api";
import { groupByPage } from "../utils/group-by-page";
import { matchCuriusPeople } from "../utils/match-people";
import { mergeFeeds } from "../utils/merge-feeds";

const STREAM_LIMIT = 100;
const READ_LATER_LIMIT = 4;
/** More than are ever shown, so the busiest page is among them. */
const PAGES_LIMIT = 30;
const OWN_HIGHLIGHTS_LIMIT = 3;

type GlossItem = FunctionReturnType<typeof api.feed.home>["items"][number];
type CuriusItem = FunctionReturnType<
	typeof api.curius.friendFeed
>["items"][number];

function fromGloss(item: GlossItem): StreamItem {
	const { _id, savedAt, kind, url, title, user } = item;
	return {
		_id,
		savedAt,
		kind,
		url,
		title,
		user,
		text: "text" in item ? item.text : undefined,
		comment: "comment" in item ? item.comment : undefined,
		commentCount: "commentCount" in item ? item.commentCount : undefined,
		externalId: "externalId" in item ? item.externalId : undefined,
	};
}

/** `match` is the author's Gloss account, when it is known. */
function fromCurius(item: CuriusItem, match?: Person): StreamItem {
	const { kind, externalId, url, title, text, createdAt } = item;
	return {
		_id: `curius:${kind}:${externalId}`,
		savedAt: createdAt,
		kind,
		url,
		title,
		text,
		externalId,
		user: match ?? { _id: `curius:${item.authorId}`, name: item.authorName },
	};
}

/** Everything the homepage shows, or `undefined` until it can appear whole. */
export function useHomeData(live: boolean): HomeData | undefined {
	const me = useQuery(api.users.getMe, live ? {} : "skip");
	const forYou = useQuery(api.feed.forYou, live ? {} : "skip");
	const pending = useQuery(api.friendships.listPending, live ? {} : "skip");
	const status = useQuery(api.curius.getConnectionStatus, live ? {} : "skip");
	const curius = useQuery(api.curius.friendFeed, live ? {} : "skip");
	const links = useQuery(api.curius.personLinks, live ? {} : "skip");
	const following = useQuery(api.curius.following, live ? {} : "skip");
	const feed = useQuery(api.feed.home, live ? { limit: STREAM_LIMIT } : "skip");
	const readLater = useQuery(
		api.bookmarks.listReadLater,
		live ? { limit: READ_LATER_LIMIT } : "skip"
	);
	const mine = useQuery(
		api.highlights.listMine,
		live
			? { paginationOpts: { numItems: OWN_HIGHLIGHTS_LIMIT, cursor: null } }
			: "skip"
	);

	const refreshFriends = useMutation(api.curius.refreshFriends);
	const connected = status?.connected === true;
	useEffect(() => {
		if (!connected) return;
		// Skipped by the server when the copy is recent. What we have stays on
		// screen either way, so a failure needs no message.
		refreshFriends().catch((error: unknown) => {
			console.warn("[Gloss] Could not refresh Curius friends:", error);
		});
	}, [connected, refreshFriends]);

	return useMemo(() => {
		if (!(me && forYou && pending && status && curius)) return undefined;
		if (!(links && feed && readLater && mine)) return undefined;
		// `null` is an answer here: Curius hasn't been read yet.
		if (following === undefined) return undefined;
		const matches = matchCuriusPeople(
			links,
			following?.people ?? [],
			feed.items.map(({ user }) => user)
		);
		const stream = mergeFeeds(
			feed.items.map(fromGloss),
			curius.items.map((item) => fromCurius(item, matches.get(item.authorId))),
			STREAM_LIMIT
		);
		return {
			me: {
				_id: me._id,
				name: me.name,
				image: me.image,
				username: me.username,
			},
			pages: groupByPage(stream).slice(0, PAGES_LIMIT),
			hasFriends: feed.hasFriends,
			notes: forYou.map(({ commentId, highlightText, ...note }) => ({
				...note,
				id: commentId,
				passage: highlightText,
			})),
			requests: pending.flatMap(({ _id, requester, mutualFriends }) =>
				requester ? [{ id: _id, from: requester, mutualFriends }] : []
			),
			readLater: readLater.items.map(({ _id, url, title, friends }) => ({
				_id,
				url,
				title,
				friends,
			})),
			readLaterTotal: readLater.total,
			highlights: mine.page.map(({ _id, url, title, text }) => ({
				_id,
				url,
				title,
				text,
			})),
			curius: status,
		};
	}, [
		curius,
		feed,
		following,
		forYou,
		links,
		me,
		mine,
		pending,
		readLater,
		status,
	]);
}
