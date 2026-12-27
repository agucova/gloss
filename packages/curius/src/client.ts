import { z } from "zod";

import { CuriusError, reasonForStatus } from "./errors";
import {
	accountSchema,
	bookmarkSchema,
	createdBookmarkSchema,
	createdHighlightSchema,
	type CuriusAccount,
	type CuriusBookmark,
	type CuriusFollowedUser,
	type CuriusFriendHighlight,
	type CuriusSearchEntry,
	followedUserSchema,
	followingRecentSchema,
	deletedSchema,
	knownPageSchema,
	pageHighlightSchema,
	searchEntrySchema,
} from "./schemas";
import { applySetCookie, type CuriusSession } from "./session";

const CURIUS_ORIGIN = "https://curius.app";
const PAGE_SIZE = 30;
const READ_ATTEMPTS = 3;
/** Curius' own client cuts the snippet here. */
const MAX_SNIPPET = 500;

export interface CuriusClientOptions {
	session: CuriusSession;
	/** Curius replaced the session, or ended it (null). Store what it says. */
	onSession?: (session: CuriusSession | null) => void | Promise<void>;
	fetch?: (url: string, init: RequestInit) => Promise<Response>;
	/** Pause before each request after the first. */
	paceMs?: number;
	timeoutMs?: number;
}

/** Items that parsed, and how many did not. */
export interface Parsed<T> {
	items: T[];
	dropped: number;
	/** How many entries the server sent, readable or not. */
	received: number;
}

/** Identifies one save. Reused on every attempt so a retry isn't a new save. */
interface Operation {
	operationId: string;
	/** The Curius account id the save belongs to. */
	ownerId: string;
}

/** `kept` means the page has become the account's own, so we left it. */
export type PageDeletion = "deleted" | "gone" | "kept";

/** How far apart our clock and Curius' may be about the same save. */
const SAME_SAVE_MS = 10 * 60 * 1000;

export interface NewBookmark extends Operation {
	url: string;
	title: string;
	snippet?: string;
}

export interface NewHighlight extends NewBookmark {
	text: string;
	contextBefore?: string;
	contextAfter?: string;
}

/**
 * Everything Gloss does with Curius goes through this interface, so a change
 * on their side is contained in one implementation.
 *
 * Every method rejects with a `CuriusError` rather than guess: an answer that
 * doesn't have the expected shape is a failure, not an empty result.
 */
export interface CuriusApi {
	/** The signed-in account. Fails with `login_required` if there is none. */
	getAccount(): Promise<CuriusAccount>;
	/**
	 * One page of saved links; an empty page marks the end. The default list
	 * leaves out to-read items, which have to be requested on their own.
	 */
	getBookmarks(
		userId: string,
		page: number,
		filter?: "toRead"
	): Promise<Parsed<CuriusBookmark>>;
	/** Every saved link, without highlights. Tells us what to expect. */
	getSearchIndex(userId: string): Promise<Parsed<CuriusSearchEntry>>;
	/** The people this account follows. */
	getFollowing(userId: string): Promise<Parsed<CuriusFollowedUser>>;
	/** Recent highlights by people this account follows, 50 at most. */
	getFriendHighlights(limit: number): Promise<Parsed<CuriusFriendHighlight>>;

	/** Save a page, unless it is saved already. */
	saveBookmark(
		bookmark: NewBookmark
	): Promise<{ linkId: string; alreadyExisted: boolean }>;
	/** Save a highlight, unless that page already has one with this text. */
	saveHighlight(highlight: NewHighlight): Promise<{
		highlightId: string;
		alreadyExisted: boolean;
		/** Whether this put the page itself in the account too. */
		createdPage: boolean;
	}>;
	/** Given the page's address, does nothing if the highlight is gone. */
	deleteHighlight(highlightId: string, url?: string): Promise<void>;
	/**
	 * Delete a page we saved at `savedAt`, if nothing has been added to it and
	 * it is still the same save. Its highlights have to be deleted before.
	 */
	deletePage(page: {
		url: string;
		ownerId: string;
		savedAt: number;
	}): Promise<PageDeletion>;
}

export function parseEach<T>(
	schema: z.ZodType<T>,
	values: unknown[]
): Parsed<T> {
	const items = values.flatMap((value) => {
		const result = schema.safeParse(value);
		return result.success ? [result.data] : [];
	});
	return {
		items,
		dropped: values.length - items.length,
		received: values.length,
	};
}

/**
 * Talks to the API behind curius.app's own pages.
 *
 * Runs on our server with the session the user handed over by connecting. It
 * presents itself as what it is: no browser headers, no borrowed origin.
 */
export class CuriusClient implements CuriusApi {
	private session: CuriusSession;
	private readonly onSession: CuriusClientOptions["onSession"];
	private readonly fetch: NonNullable<CuriusClientOptions["fetch"]>;
	private readonly paceMs: number;
	private readonly timeoutMs: number;
	private started = false;

	constructor(options: CuriusClientOptions) {
		this.session = options.session;
		this.onSession = options.onSession;
		this.fetch = options.fetch ?? ((url, init) => fetch(url, init));
		this.paceMs = options.paceMs ?? 300;
		this.timeoutMs = options.timeoutMs ?? 20_000;
	}

	async getAccount() {
		return parse(accountSchema, await this.query("user.me"));
	}

	async getBookmarks(userId: string, page: number, filter?: "toRead") {
		const data = await this.query("bookmark.listByHandle", {
			userId,
			limit: PAGE_SIZE,
			page,
			...(filter && { filter }),
		});
		const { bookmarks } = parse(
			z.object({ bookmarks: z.array(z.unknown()) }),
			data
		);
		return parseEach(bookmarkSchema, bookmarks);
	}

	async getSearchIndex(userId: string) {
		const data = await this.query("bookmark.listAllForSearch", { userId });
		return parseEach(searchEntrySchema, parse(z.array(z.unknown()), data));
	}

	async getFollowing(userId: string) {
		const data = await this.query("user.following", { userId });
		return parseEach(followedUserSchema, parse(z.array(z.unknown()), data));
	}

	async getFriendHighlights(limit: number) {
		const data = await this.query("highlight.followingRecent", { limit });
		return parseEach(followingRecentSchema, parse(z.array(z.unknown()), data));
	}

	async saveBookmark(bookmark: NewBookmark) {
		const page = await this.getPage(bookmark.url);
		if (page?.bookmark) return { linkId: page.link.id, alreadyExisted: true };
		const data = await this.mutate("bookmark.create", describePage(bookmark));
		const { link } = parse(createdBookmarkSchema, data);
		return { linkId: link.id, alreadyExisted: false };
	}

	async saveHighlight(highlight: NewHighlight) {
		const page = await this.getPage(highlight.url);
		const twin = parseEach(
			pageHighlightSchema,
			page?.highlights ?? []
		).items.find(
			(h) => h.userId === highlight.ownerId && h.text === highlight.text
		);
		if (twin) {
			return { highlightId: twin.id, alreadyExisted: true, createdPage: false };
		}
		// `position` is left out: it is optional, and places text in a PDF.
		const data = await this.mutate("highlight.saveSnippet", {
			...describePage(highlight),
			text: highlight.text,
			rawText: highlight.text,
			contextBefore: highlight.contextBefore || undefined,
			contextAfter: highlight.contextAfter || undefined,
		});
		const { id } = parse(createdHighlightSchema, data);
		return {
			highlightId: id,
			alreadyExisted: false,
			createdPage: !page?.bookmark,
		};
	}

	async deleteHighlight(highlightId: string, url?: string) {
		const id = toNumericId(highlightId);
		if (url !== undefined) {
			const page = await this.getPage(url);
			const listed = parseEach(pageHighlightSchema, page?.highlights ?? []);
			const isThere = listed.items.some((h) => h.id === highlightId);
			// If the list can't be read in full, trying is the only way to know.
			if (!isThere && listed.dropped === 0) return;
		}
		await this.mutate("highlight.delete", { id });
	}

	async deletePage({
		url,
		ownerId,
		savedAt,
	}: Parameters<CuriusApi["deletePage"]>[0]): Promise<PageDeletion> {
		const page = await this.getPage(url);
		if (!page?.bookmark) return "gone";
		const { id, createdAt } = page.bookmark;
		// Deleted there and saved again would be the user's own save.
		const age = Math.abs(Date.parse(createdAt ?? "") - savedAt);
		if (!(age <= SAME_SAVE_MS) || !isUntouched(page, ownerId)) return "kept";
		const data = await this.mutate("bookmark.delete", {
			id: toNumericId(id),
		});
		parse(deletedSchema, data);
		return "deleted";
	}

	/** What Curius knows about a page, which may only be other people's. */
	private async getPage(url: string) {
		return parse(
			knownPageSchema,
			await this.query("bookmark.getByUrl", { url })
		);
	}

	private async query(procedure: string, input?: unknown): Promise<unknown> {
		const query =
			input === undefined
				? ""
				: `?input=${encodeURIComponent(JSON.stringify(input))}`;
		for (let attempt = 1; ; attempt++) {
			await this.pace(attempt);
			try {
				return await this.request(`${procedure}${query}`, { method: "GET" });
			} catch (error) {
				const temporary =
					error instanceof CuriusError && error.reason === "unreachable";
				if (!temporary || attempt === READ_ATTEMPTS) throw error;
			}
		}
	}

	/** Sent once. Whoever owns the save decides about another attempt. */
	private async mutate(procedure: string, input: unknown): Promise<unknown> {
		await this.pace(1);
		return await this.request(procedure, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(input),
		});
	}

	private async pace(attempt: number): Promise<void> {
		if (this.started) {
			const delay = this.paceMs * attempt ** 2;
			await new Promise((resolve) => setTimeout(resolve, delay));
		}
		this.started = true;
	}

	private async updateSession(headers: Headers): Promise<void> {
		const next = applySetCookie(this.session, headers.getSetCookie());
		if (next === this.session) return;
		// An ended session is kept here, so the next request says so by failing.
		if (next) this.session = next;
		await this.onSession?.(next);
	}

	private async request(path: string, init: RequestInit): Promise<unknown> {
		let response: Response;
		try {
			response = await this.fetch(`${CURIUS_ORIGIN}/trpc/${path}`, {
				...init,
				headers: {
					...init.headers,
					Cookie: `${this.session.name}=${this.session.value}`,
				},
				redirect: "manual",
				signal: AbortSignal.timeout(this.timeoutMs),
			});
		} catch (error) {
			throw new CuriusError("unreachable", "Couldn't reach Curius", {
				cause: error,
			});
		}
		await this.updateSession(response.headers);
		if (!response.ok) {
			throw new CuriusError(
				reasonForStatus(response.status),
				`Curius answered with status ${response.status}`
			);
		}
		const body: unknown = await response.json().catch(() => null);
		const { result } = parse(
			z.object({ result: z.object({ data: z.unknown() }) }),
			body
		);
		return result.data;
	}
}

function parse<T>(schema: z.ZodType<T>, data: unknown): T {
	const result = schema.safeParse(data);
	if (result.success) return result.data;
	throw new CuriusError(
		"unexpected_response",
		"Curius answered in a form we don't recognize"
	);
}

/**
 * Whether the account has done nothing with a page but save it. Anything we
 * can't read counts as something, since a deleted page can't be brought back.
 *
 * `updatedAt` is no help: we don't know whether Curius changes it when a
 * highlight is added or deleted, which Gloss does itself. So an edit to a field
 * that isn't checked here, such as the title, goes unnoticed.
 */
function isUntouched(
	{ bookmark, highlights }: NonNullable<z.infer<typeof knownPageSchema>>,
	ownerId: string
): boolean {
	if (!bookmark || !highlights) return false;
	const { note, isFavorite, isToRead, tags } = bookmark;
	const { items, dropped } = parseEach(pageHighlightSchema, highlights);
	return (
		(note === null || note === "") &&
		isFavorite === false &&
		isToRead === false &&
		Array.isArray(tags) &&
		tags.length === 0 &&
		dropped === 0 &&
		!items.some((h) => h.userId === ownerId)
	);
}

function describePage(page: NewBookmark) {
	return {
		url: page.url,
		submittedUrl: page.url,
		operation: { ownerId: page.ownerId, id: page.operationId },
		title: page.title,
		snippet: page.snippet?.slice(0, MAX_SNIPPET) || undefined,
	};
}

/** Curius identifies links and highlights by number; we store ids as text. */
function toNumericId(id: string): number {
	const number = Number(id);
	if (Number.isSafeInteger(number) && number > 0) return number;
	throw new CuriusError("unexpected_response", "Not a Curius id");
}
