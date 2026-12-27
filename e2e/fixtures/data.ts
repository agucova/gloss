/** Shortcuts for putting the backend into a given state as a given user. */

import type { Id } from "../../convex/_generated/dataModel";
import type { TestUser } from "./backend";

import { api } from "../../convex/_generated/api";

export async function userId(user: TestUser): Promise<Id<"users">> {
	const me = await user.client.query(api.users.getMe, {});
	if (!me) throw new Error(`${user.email} is not signed in`);
	return me._id;
}

/** Two requests in opposite directions make a friendship. */
export async function befriend(a: TestUser, b: TestUser): Promise<void> {
	await requestFriend(a, b);
	await requestFriend(b, a);
}

export async function requestFriend(
	from: TestUser,
	to: TestUser
): Promise<void> {
	await from.client.mutation(api.friendships.sendRequest, {
		addresseeId: await userId(to),
	});
}

export async function addHighlight(
	user: TestUser,
	url: string,
	text: string,
	visibility: "private" | "friends" | "public",
	/** Nothing goes to Curius unless this is true. */
	toCurius?: boolean
) {
	return await user.client.mutation(api.highlights.create, {
		url,
		text,
		visibility,
		toCurius,
		selector: {
			quote: { type: "TextQuoteSelector", exact: text, prefix: "", suffix: "" },
		},
	});
}

export async function addBookmark(
	user: TestUser,
	bookmark: {
		url: string;
		title: string;
		tags?: string[];
		/** For friends when absent, as for any new account. */
		visibility?: "private" | "friends" | "public";
		toCurius?: boolean;
	}
) {
	return await user.client.mutation(api.bookmarks.create, bookmark);
}

/** The highlights on a page that `user` may see. */
export async function highlightsOn(user: TestUser, url: string) {
	const found = await user.client.query(api.highlights.getByUrl, { url });
	return Array.isArray(found) ? found : found.items;
}
