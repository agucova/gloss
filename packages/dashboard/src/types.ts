export interface Person {
	_id: string;
	name: string;
	image?: string;
	username?: string;
}

/** One thing a friend did, on Gloss or still on Curius. */
export interface StreamItem {
	_id: string;
	savedAt: number;
	kind: "highlight" | "bookmark";
	url: string;
	text?: string;
	title?: string;
	/** Id in Curius, for items that came from there. */
	externalId?: string;
	user: Person | null;
}

export interface SavedPage {
	_id: string;
	url: string;
	title?: string;
}

export interface OwnHighlight {
	_id: string;
	url: string;
	title?: string;
	text: string;
}

export interface HomeData {
	stream: StreamItem[];
	hasFriends: boolean;
	readLater: SavedPage[];
	readLaterTotal: number;
	highlights: OwnHighlight[];
	curiusConnected: boolean;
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
