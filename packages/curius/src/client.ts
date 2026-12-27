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
	highlightSchema,
	savedPageSchema,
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
	/** Recent highlights by people this account follows. */
	getFriendHighlights(limit: number): Promise<Parsed<CuriusFriendHighlight>>;

	/** Save a page, unless it is saved already. */
	saveBookmark(
		bookmark: NewBookmark
	): Promise<{ linkId: string; alreadyExisted: boolean }>;
	/** Save a highlight, unless that page already has one with this text. */
	saveHighlight(
		highlight: NewHighlight
	): Promise<{ highlightId: string; alreadyExisted: boolean }>;
	deleteHighlight(highlightId: string): Promise<void>;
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
		const saved = await this.getSavedPage(bookmark.url);
		if (saved) return { linkId: saved.linkId, alreadyExisted: true };
		const data = await this.mutate("bookmark.create", describePage(bookmark));
		const { link } = parse(createdBookmarkSchema, data);
		return { linkId: link.id, alreadyExisted: false };
	}

	async saveHighlight(highlight: NewHighlight) {
		const saved = await this.getSavedPage(highlight.url);
		const twin = saved?.highlights.find(({ text }) => text === highlight.text);
		if (twin) return { highlightId: twin.id, alreadyExisted: true };
		// `position` is left out: it is optional, and places text in a PDF.
		const data = await this.mutate("highlight.saveSnippet", {
			...describePage(highlight),
			text: highlight.text,
			rawText: highlight.text,
			contextBefore: highlight.contextBefore || undefined,
			contextAfter: highlight.contextAfter || undefined,
		});
		const { id } = parse(createdHighlightSchema, data);
		return { highlightId: id, alreadyExisted: false };
	}

	async deleteHighlight(highlightId: string) {
		await this.mutate("highlight.delete", { id: toNumericId(highlightId) });
	}

	private async getSavedPage(url: string) {
		const saved = parse(
			savedPageSchema,
			await this.query("bookmark.getByUrl", { url })
		);
		return saved
			? {
					linkId: saved.link.id,
					highlights: parseEach(highlightSchema, saved.highlights).items,
				}
			: null;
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
