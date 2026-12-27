import type { PageGroup } from "./utils/group-by-page";
import type { CuriusStatus } from "./utils/notice";

export interface Person {
	_id: string;
	name: string;
	image?: string;
	username?: string;
}

/** What someone wrote beside a passage they marked. */
export interface FirstComment {
	content: string;
	author: Person;
}

/** One thing a friend did, on Gloss or still on Curius. */
export interface StreamItem {
	_id: string;
	savedAt: number;
	kind: "highlight" | "bookmark";
	url: string;
	text?: string;
	title?: string;
	comment?: FirstComment;
	commentCount?: number;
	/** Id in Curius, for items that came from there. */
	externalId?: string;
	user: Person | null;
}

export interface SavedPage {
	_id: string;
	url: string;
	title?: string;
	/** Friends who marked or saved it too, if that was looked up. */
	friends?: Person[];
}

export interface OwnHighlight {
	_id: string;
	url: string;
	title?: string;
	text: string;
}

/** A comment meant for the reader. */
export interface Note {
	id: string;
	kind: "reply" | "mention" | "comment";
	content: string;
	savedAt: number;
	author: Person;
	/** The passage it is about. */
	passage: string;
	url: string;
	title?: string;
}

export interface FriendRequest {
	id: string;
	from: Person;
	/** Names of friends the two have in common. */
	mutualFriends: string[];
}

export interface HomeData {
	me: Person;
	/** What friends marked, a page at a time, most recent first. */
	pages: PageGroup[];
	hasFriends: boolean;
	notes: Note[];
	requests: FriendRequest[];
	readLater: SavedPage[];
	readLaterTotal: number;
	highlights: OwnHighlight[];
	curius: CuriusStatus;
}

export interface HomeSnapshot extends HomeData {
	/** Account the content belongs to, so it is never shown to another one. */
	userId: string;
}

/** What differs between the web app and the extension's new tab page. */
export interface HomeHost {
	/** Origin for links into the web app; `""` inside the web app itself. */
	webUrl: string;
	/** Where pages open: the new tab becomes the page, the web app stays. */
	pageTarget: "_self" | "_blank";
}
