/**
 * What is highlighted on this page, and every action on it.
 *
 * Owns the conversation with the background worker. Each action either
 * succeeds or leaves the reader's work on screen with a way to try again.
 */

import type { Highlight, HighlightManager } from "@gloss/anchoring";

import type { Id } from "../../../convex/_generated/dataModel";
import type { BridgeHighlight } from "../utils/curius-bridge";
import type { PageSelection } from "./selection";

import {
	type ErrorCode,
	type Friend,
	type Highlight as ServerHighlight,
	isErrorResponse,
	type LoadedHighlight,
	type Message,
	type MessageResponse,
	type PageHighlight,
	sendMessage,
	type UserSettings,
} from "../utils/messages";
import { normalizeUrl } from "../utils/url";
import {
	afterDeleting,
	type Audience,
	type CuriusCopy,
	defaultAudience,
	sendsToCurius,
	type Visibility,
} from "./audience";
import { savedTime } from "./format";
import { randomId } from "./random-id";
import {
	comments,
	currentUserId,
	drafts,
	panel,
	setComments,
	setCurrentUserId,
	setIncomplete,
	setListOpen,
	setNotesVisible,
	setPanel,
	setSelection,
	setToast,
	setUserSettings,
	updateComments,
	userSettings,
} from "./store";

/** What the UI knows about a highlight beyond where it is. */
export interface HighlightDetails {
	userId: string | null;
	/** Decides the person's color. See `personKey`. */
	personId: string;
	userName: string;
	userImage?: string | null;
	text: string;
	createdAt?: number;
	visibility?: Visibility;
	/** Absent until saved, and for highlights that live on Curius. */
	serverId?: Id<"highlights">;
	externalId?: string;
	/** For your own highlights: whether it is saved to Curius too. */
	copy: CuriusCopy;
	/** Set when this is someone's highlight on Curius rather than on Gloss. */
	curius?: { handle?: string };
}

interface UnsavedHighlight {
	id: string;
	/** The same on every attempt, so the server saves it only once. */
	clientId: string;
	url: string;
	page: PageSelection;
	/** What the reader was shown. Null if signed out, when there is no saying. */
	audience: Audience | null;
}

type Failure = { error: string; code: ErrorCode };
type Success<T extends Message["type"]> = Exclude<
	MessageResponse<T>,
	{ error: string }
>;

const REQUEST_TIMEOUT_MS = 15_000;
/** Reloading more often than this on tab focus would only add traffic. */
const REFRESH_AFTER_MS = 60_000;
const LOAD_RETRY_DELAYS_MS = [2000, 10_000, 30_000];
const NOTES_VISIBLE_KEY = "glossAnnotationsToggled";
const LOCAL_PREFIX = "local:";

/** Where Gloss sends nothing about a page unless the reader acts. */
export function isPrivateWindow(): boolean {
	return browser.extension.inIncognitoContext;
}

/** Send a message, turning every way it can fail into a `Failure`. */
async function request<T extends Message>(
	message: T
): Promise<Success<T["type"]> | Failure> {
	const timeout = Promise.withResolvers<undefined>();
	const timer = setTimeout(
		() => timeout.resolve(undefined),
		REQUEST_TIMEOUT_MS
	);
	try {
		const response = await Promise.race([
			sendMessage(message),
			timeout.promise,
		]);
		if (response === undefined) {
			return { error: "No answer from Gloss", code: "unknown" };
		}
		if (isErrorResponse(response)) {
			return { error: response.error, code: response.code ?? "unknown" };
		}
		return response as Success<T["type"]>;
	} catch (error) {
		return { error: String(error), code: "unknown" };
	} finally {
		clearTimeout(timer);
	}
}

function failed(response: object): response is Failure {
	return isErrorResponse(response);
}

function toMetadata(details: HighlightDetails): Record<string, unknown> {
	return { ...details };
}

export function detailsOf(highlight: Highlight): HighlightDetails {
	return highlight.metadata as unknown as HighlightDetails;
}

/** Whether a highlight exists only in this tab so far. */
export function isUnsaved(id: string): boolean {
	return id.startsWith(LOCAL_PREFIX);
}

function toHighlight(server: ServerHighlight): Highlight {
	const isOwn = server.userId === currentUserId();
	const userName = server.user?.name ?? "Someone";
	return {
		id: server._id,
		selector: server.selector as Highlight["selector"],
		// `arrangePeople` gives friends their color and line.
		style: isOwn ? "own" : "friend-more",
		emphasisSuffix: isOwn ? "own" : undefined,
		metadata: toMetadata({
			userId: server.userId,
			personId: server.userId,
			userName,
			userImage: server.user?.image,
			text: server.text,
			createdAt: savedTime(server),
			visibility: server.visibility as Visibility,
			serverId: server._id,
			externalId: server.externalId,
			copy: copyOf(server),
		}),
	};
}

function copyOf(server: ServerHighlight & CuriusCopy): CuriusCopy {
	return { toCurius: server.toCurius, curius: server.curius };
}

function bridgeId(externalId: string): string {
	return `curius:${externalId}`;
}

function fromCurius(bridged: BridgeHighlight): Highlight {
	return {
		id: bridgeId(bridged.externalId),
		selector: bridged.selector as Highlight["selector"],
		style: "friend-more",
		metadata: toMetadata({
			userId: null,
			personId: `curius:${bridged.user.curiusUserId}`,
			userName: bridged.user.name,
			text: bridged.text,
			externalId: bridged.externalId,
			copy: {},
			curius: { handle: bridged.user.handle },
		}),
	};
}

/** Two URLs with the same key hold the same highlights. */
export function pageKey(href: string): string {
	try {
		return normalizeUrl(href);
	} catch {
		return href;
	}
}

export class PageSession {
	private readonly manager: HighlightManager;
	private readonly signIn: () => void;
	private readonly onLoaded: () => void;

	private readonly unsaved = new Map<string, UnsavedHighlight>();
	private readonly saving = new Set<string>();
	/** Notes that may or may not have been stored, by highlight. */
	private readonly noteAttempts = new Map<
		string,
		{ note: string; clientId: string }
	>();
	/** Counts changes to each highlight, as answers can arrive out of order. */
	private readonly changes = new Map<string, number>();
	/** Identifies the current load; answers to older ones are ignored. */
	private generation = 0;
	private loadedAt = 0;
	private loadRetry: ReturnType<typeof setTimeout> | null = null;
	private loadAttempt = 0;
	private active = false;

	constructor(options: {
		manager: HighlightManager;
		signIn: () => void;
		onLoaded: () => void;
	}) {
		this.manager = options.manager;
		this.signIn = options.signIn;
		this.onLoaded = options.onLoaded;
	}

	// ─── Lifecycle ───────────────────────────────────────

	async start(): Promise<void> {
		this.active = true;
		await this.refreshAccount();
		await this.load();
	}

	/** Take everything off the page. */
	stop(): void {
		this.active = false;
		this.reset();
	}

	private reset(): void {
		this.generation++;
		if (this.loadRetry !== null) clearTimeout(this.loadRetry);
		this.loadRetry = null;
		this.loadAttempt = 0;
		setSelection(null);
		setPanel(null);
		setListOpen(false);
		setNotesVisible(false);
		setComments(new Map());
		setIncomplete(false);
		this.manager.clear();
	}

	/** The page navigated to a different URL without reloading. */
	async navigate(): Promise<void> {
		if (!this.active) return;
		this.reset();
		await this.load();
	}

	/** Someone signed in or out, here or in another tab. */
	async accountChanged(): Promise<void> {
		if (!this.active) return;
		await this.refreshAccount();
		this.reset();
		await this.load();
		if (currentUserId()) await this.retryUnsaved();
	}

	/** Changed on the web or elsewhere, or gone because of a sign-out. */
	async settingsChanged(next: UserSettings | null): Promise<void> {
		const previous = userSettings();
		setUserSettings(next);
		if (!this.active || !previous || !next) return;
		if (
			previous.highlightDisplayFilter !== next.highlightDisplayFilter ||
			previous.commentDisplayMode !== next.commentDisplayMode
		) {
			await this.load();
		}
	}

	/** The reader came back to this tab. */
	async revisit(): Promise<void> {
		if (this.active && Date.now() - this.loadedAt > REFRESH_AFTER_MS) {
			await this.load();
		}
	}

	async reconnected(): Promise<void> {
		if (!this.active) return;
		await this.load();
		await this.retryUnsaved();
	}

	private async refreshAccount(): Promise<void> {
		const status = await request({ type: "GET_AUTH_STATUS" });
		if (failed(status)) return;
		setCurrentUserId(status.user?._id ?? null);
		if (!status.authenticated) return;
		const response = await request({ type: "GET_USER_SETTINGS" });
		if (!failed(response)) setUserSettings(response.settings);
	}

	private find(id: string): Highlight | undefined {
		return this.manager.getAll().find((highlight) => highlight.id === id);
	}

	// ─── Loading ─────────────────────────────────────────

	private async load(): Promise<void> {
		if (!this.active) return;
		const generation = ++this.generation;
		const url = location.href;
		this.showUnsaved();
		if (isPrivateWindow()) {
			// Looking a page up would tell the server about it. What was made here
			// stays, since not having looked says nothing about it.
			await this.restoreNotesVisible(generation);
			if (generation === this.generation) this.onLoaded();
			return;
		}

		// Curius is slower and optional, so it never holds up our own.
		void this.loadCurius(url, generation);

		const response = await request({ type: "LOAD_HIGHLIGHTS", url });
		if (generation !== this.generation) return;
		if (failed(response)) {
			setIncomplete(true);
			this.scheduleLoadRetry();
			return;
		}
		this.loadAttempt = 0;
		this.loadedAt = Date.now();

		const fresh = new Map(
			response.highlights.map((server) => [server._id, toHighlight(server)])
		);
		for (const { metadata } of fresh.values()) {
			// Someone who moved to Gloss brought the same highlight along.
			if (typeof metadata?.externalId === "string") {
				this.manager.remove(bridgeId(metadata.externalId));
			}
		}
		for (const known of this.manager.getAll()) {
			const { serverId } = detailsOf(known);
			if (!serverId) continue;
			const next = fresh.get(serverId);
			if (next) this.manager.update(known.id, next);
			// Missing from an answer cut short doesn't mean deleted.
			else if (!response.incomplete) this.manager.remove(known.id);
		}
		this.manager.load([...fresh.values()].filter(({ id }) => !this.find(id)));
		setIncomplete(response.incomplete);
		this.showNotes(response.highlights, response.incomplete);
		await this.restoreNotesVisible(generation);
		if (generation === this.generation) this.onLoaded();
	}

	private scheduleLoadRetry(): void {
		const delay = LOAD_RETRY_DELAYS_MS[this.loadAttempt];
		if (delay === undefined) return;
		this.loadAttempt++;
		this.loadRetry = setTimeout(() => {
			this.loadRetry = null;
			void this.load();
		}, delay);
	}

	private showNotes(loaded: LoadedHighlight[], isPartial: boolean): void {
		const known = comments();
		const next = new Map(isPartial ? known : []);
		for (const { _id, comments: sent } of loaded) {
			// A thread opened earlier is better than none.
			next.set(_id, sent ?? known.get(_id) ?? null);
		}
		setComments(next);
	}

	private async restoreNotesVisible(generation: number): Promise<void> {
		const stored = await browser.storage.sync.get(NOTES_VISIBLE_KEY);
		if (generation !== this.generation) return;
		const preference = stored[NOTES_VISIBLE_KEY];
		setNotesVisible(
			typeof preference === "boolean"
				? preference
				: userSettings()?.commentDisplayMode === "expanded"
		);
	}

	private async loadCurius(url: string, generation: number): Promise<void> {
		if (!currentUserId()) return;
		const response = await request({ type: "LOAD_CURIUS_BRIDGE", url });
		if (generation !== this.generation || failed(response)) return;
		const known = new Set(
			this.manager.getAll().map(({ metadata }) => metadata?.externalId)
		);
		this.manager.load(
			response.highlights
				.map(fromCurius)
				.filter(({ metadata }) => !known.has(metadata?.externalId))
		);
	}

	// ─── Creating ────────────────────────────────────────

	/**
	 * Highlight a selection. It appears at once; if saving fails it stays on
	 * the page, marked as unsaved, until the reader retries or discards it.
	 */
	async create(
		page: PageSelection,
		options: { note: boolean; audience: Audience | null }
	): Promise<void> {
		const clientId = randomId();
		const id = LOCAL_PREFIX + clientId;
		this.unsaved.set(id, {
			id,
			clientId,
			url: location.href,
			page,
			audience: options.audience,
		});
		this.showUnsaved();
		if (options.note) {
			setPanel({ highlightId: id, line: 0, focusInput: true });
		}
		await this.save(id);
	}

	/** Show this page's unsaved highlights, e.g. after navigating back to it. */
	private showUnsaved(): void {
		const here = pageKey(location.href);
		this.manager.load(
			[...this.unsaved.values()]
				.filter(({ id, url }) => !this.find(id) && pageKey(url) === here)
				.map(({ id, page }) => ({
					id,
					selector: page.selector,
					style: "saving",
					emphasisSuffix: "own",
					metadata: toMetadata({
						userId: currentUserId(),
						personId: currentUserId() ?? "you",
						userName: "You",
						text: page.text,
						copy: {},
					}),
				}))
		);
	}

	private async save(id: string): Promise<void> {
		const item = this.unsaved.get(id);
		if (!item || this.saving.has(id)) return;
		if (!currentUserId()) {
			this.reportUnsaved("unauthenticated");
			return;
		}
		this.saving.add(id);
		const audience =
			item.audience ?? defaultAudience(userSettings(), isPrivateWindow());
		const response = await request({
			type: "CREATE_HIGHLIGHT",
			clientId: item.clientId,
			url: item.url,
			selector: item.page.selector,
			text: item.page.text,
			visibility: audience.visibility,
			// Sending can have been turned off since, but never the reverse.
			toCurius: audience.toCurius && sendsToCurius(userSettings()),
		});
		this.saving.delete(id);
		if (failed(response)) {
			if (response.code === "deleted") this.forget(id);
			else if (this.unsaved.has(id)) this.reportUnsaved(response.code);
			return;
		}
		if (this.unsaved.has(id)) {
			this.adopt(id, response.highlight);
			this.announceFirstSend(response.highlight);
		} else {
			// Discarded while the request was under way.
			await request({ type: "DELETE_HIGHLIGHT", id: response.highlight._id });
		}
	}

	/** Turn an unsaved highlight into the server's copy of it. */
	private adopt(id: string, server: ServerHighlight): void {
		this.unsaved.delete(id);
		const draft = drafts.get(id);
		if (draft) {
			drafts.delete(id);
			drafts.set(server._id, draft);
		}
		if (this.find(server._id)) this.manager.remove(id);
		else this.manager.update(id, toHighlight(server));
		const open = panel();
		if (open?.highlightId === id) {
			setPanel({ ...open, highlightId: server._id });
		}
	}

	/** Say once, ever, that saves go to Curius, while this one can be stopped. */
	private announceFirstSend(server: ServerHighlight): void {
		const settings = userSettings();
		if (!copyOf(server).toCurius || settings?.firstSendShown !== false) return;
		setUserSettings({ ...settings, firstSendShown: true });
		void request({ type: "CURIUS_MARK_FIRST_SEND_SHOWN" });
		setToast({
			durationMs: 9000,
			message: "Saved. It's going to your Curius too, where anyone can see it.",
			actions: [
				{
					label: "Turn off",
					run: () => {
						setToast(null);
						void this.stopSending(server._id);
					},
				},
			],
		});
	}

	private async stopSending(id: Id<"highlights">): Promise<void> {
		const [setting, highlight] = await Promise.all([
			request({ type: "CURIUS_SET_SEND_NEW_SAVES", on: false }),
			request({ type: "UPDATE_HIGHLIGHT", id, updates: { toCurius: false } }),
		]);
		if (!failed(highlight)) {
			this.manager.update(id, toHighlight(highlight.highlight));
		}
		const failure = [setting, highlight].find((response) => failed(response));
		if (failure && failed(failure)) {
			this.reportFailure("turn off saving to Curius", failure.code, () =>
				this.stopSending(id)
			);
			return;
		}
		const settings = userSettings();
		if (settings) setUserSettings({ ...settings, sendNewSaves: false });
	}

	private async retryUnsaved(): Promise<void> {
		if (this.unsaved.size === 0) return;
		setToast(null);
		// An audience changed elsewhere can be why the server refused.
		const synced = await request({ type: "SYNC_USER_SETTINGS" });
		if (!failed(synced)) setUserSettings(synced.settings);
		for (const id of this.unsaved.keys()) {
			// oxlint-disable-next-line no-await-in-loop -- one at a time on purpose
			await this.save(id);
		}
	}

	/** Drop an unsaved highlight and anything written about it. */
	private forget(id: string): void {
		if (panel()?.highlightId === id) setPanel(null);
		this.unsaved.delete(id);
		drafts.delete(id);
		this.manager.remove(id);
	}

	private discardUnsaved(): void {
		for (const id of this.unsaved.keys()) this.forget(id);
		setToast(null);
	}

	private reportUnsaved(code: ErrorCode): void {
		for (const id of this.unsaved.keys()) this.manager.setStyle(id, "pending");
		const count = this.unsaved.size;
		const what = count === 1 ? "this highlight" : `${count} highlights`;
		const discard = { label: "Discard", run: () => this.discardUnsaved() };
		if (code === "unauthenticated") {
			setToast({
				message: `Sign in to save ${what}.`,
				actions: [{ label: "Sign in", run: this.signIn }, discard],
				sticky: true,
			});
			return;
		}
		setToast({
			message:
				code === "offline"
					? `You're offline. Gloss will save ${what} when you reconnect.`
					: `Couldn't save ${what}.`,
			actions: [
				{ label: "Retry", run: () => void this.retryUnsaved() },
				discard,
			],
			sticky: true,
		});
	}

	// ─── Changing ────────────────────────────────────────

	async remove(id: string): Promise<void> {
		const highlight = this.find(id);
		if (!highlight) return;
		setPanel(null);
		this.manager.remove(id);

		const { serverId, copy } = detailsOf(highlight);
		const outcome = afterDeleting(copy, userSettings());
		if (!serverId) {
			this.unsaved.delete(id);
			drafts.delete(id);
			if (this.unsaved.size === 0) setToast(null);
			return;
		}
		const response = await request({ type: "DELETE_HIGHLIGHT", id: serverId });
		if (!failed(response)) {
			drafts.delete(id);
			if (outcome) setToast({ message: outcome, actions: [] });
			this.offerPageRemoval(response.leftOnCurius);
			return;
		}
		this.manager.load([highlight]);
		this.reportFailure("delete this highlight", response.code, () =>
			this.remove(id)
		);
	}

	/** @returns whether this is still the latest change, once it is answered */
	private startChange(id: string): () => boolean {
		const change = (this.changes.get(id) ?? 0) + 1;
		this.changes.set(id, change);
		return () => this.changes.get(id) === change;
	}

	async setAudience(id: string, audience: Audience): Promise<void> {
		const highlight = this.find(id);
		if (!highlight) return;
		const { serverId, copy } = detailsOf(highlight);
		if (!serverId) return;
		const { visibility, toCurius } = audience;
		const isLatest = this.startChange(id);
		this.manager.update(id, {
			...highlight,
			metadata: {
				...highlight.metadata,
				visibility,
				copy: { ...copy, toCurius },
			},
		});
		const response = await request({
			type: "UPDATE_HIGHLIGHT",
			id: serverId,
			updates: {
				visibility,
				// Left out when Curius has no part in it, before or after.
				...((toCurius || copy.toCurius) && { toCurius }),
			},
		});
		if (!isLatest()) return;
		if (failed(response)) {
			this.manager.update(id, highlight);
			this.reportFailure("change who can see this", response.code, () =>
				this.setAudience(id, audience)
			);
			return;
		}
		// Only the server knows whether a copy was on its way.
		this.manager.update(id, toHighlight(response.highlight));
	}

	/** Delete the copy on Curius and keep the highlight in Gloss. */
	async removeCuriusCopy(id: Id<"highlights">): Promise<void> {
		this.startChange(id);
		const response = await request({
			type: "CURIUS_REMOVE_COPY",
			item: { highlightId: id },
		});
		if (failed(response)) {
			this.reportFailure("remove it from Curius", response.code, () =>
				this.removeCuriusCopy(id)
			);
			return;
		}
		const highlight = this.find(id);
		if (highlight) {
			this.manager.update(id, {
				...highlight,
				metadata: {
					...highlight.metadata,
					copy: {
						toCurius: false,
						// Public until Curius has been asked, which happens later.
						curius: { state: "sent", createdByGloss: true, removing: true },
					} satisfies CuriusCopy,
				},
			});
		}
		this.offerPageRemoval(response.leftOnCurius);
	}

	/**
	 * Curius saves a page along with its highlights, so removing the last of
	 * them leaves the page there on its own.
	 */
	private offerPageRemoval(page: { urlHash: string } | null | undefined): void {
		if (!page) return;
		setToast({
			message: "Its page is still on Curius.",
			actions: [
				{
					label: "Remove it there",
					run: () => {
						setToast(null);
						void this.removeCuriusPage(page.urlHash);
					},
				},
			],
		});
	}

	private async removeCuriusPage(urlHash: string): Promise<void> {
		const response = await request({
			type: "CURIUS_REMOVE_COPY",
			item: { urlHash },
		});
		if (failed(response)) {
			this.reportFailure("remove the page from Curius", response.code, () =>
				this.removeCuriusPage(urlHash)
			);
			return;
		}
		// Not "Removed": Curius is asked later, and may have reason to keep it.
		setToast({ message: "Removing it from Curius.", actions: [] });
	}

	/** @returns what went wrong, or null once the note is saved */
	async addNote(
		id: string,
		content: string,
		mentions: Id<"users">[],
		parentId?: Id<"comments">
	): Promise<string | null> {
		// The server ignores edits on a repeat, so an edited note is a new one.
		const note = `${parentId ?? ""} ${content}`;
		const previous = this.noteAttempts.get(id);
		const clientId = previous?.note === note ? previous.clientId : randomId();
		this.noteAttempts.set(id, { note, clientId });
		const response = await request({
			type: "CREATE_COMMENT",
			clientId,
			highlightId: id as Id<"highlights">,
			content,
			mentions,
			parentId,
		});
		if (failed(response)) {
			if (response.code === "offline") return "You're offline. Not sent yet.";
			if (response.code === "unauthenticated") return "Sign in to send this.";
			if (response.code === "deleted") {
				this.noteAttempts.delete(id);
				return "This was sent, then deleted. Send again to add it back.";
			}
			return "Not sent. Try again.";
		}
		this.noteAttempts.delete(id);
		// Without the rest, this one note would look like the whole thread.
		if (comments().get(id) === null) {
			await this.refreshNotes(id);
			return null;
		}
		updateComments(id, (current) => [
			...current.filter(({ _id }) => _id !== response.comment._id),
			response.comment,
		]);
		return null;
	}

	async deleteNote(id: string, noteId: Id<"comments">): Promise<void> {
		const response = await request({ type: "DELETE_COMMENT", id: noteId });
		if (failed(response)) {
			this.reportFailure("delete this comment", response.code, () =>
				this.deleteNote(id, noteId)
			);
			return;
		}
		updateComments(id, (current) =>
			current.filter(({ _id }) => _id !== noteId)
		);
	}

	async refreshNotes(id: string): Promise<void> {
		const response = await request({
			type: "LOAD_COMMENTS",
			highlightId: id as Id<"highlights">,
		});
		if (!failed(response)) {
			updateComments(id, () => response.comments);
		} else if (comments().get(id) === null) {
			this.reportFailure("load the comments", response.code, () =>
				this.refreshNotes(id)
			);
		}
	}

	/**
	 * Find out whether Curius can be reached, which changes at any time. An old
	 * answer is dropped, so that nothing is promised because of it.
	 */
	async checkCurius(): Promise<void> {
		const response = await request({ type: "SYNC_USER_SETTINGS" });
		if (!failed(response) && response.fresh) {
			setUserSettings(response.settings);
			return;
		}
		const known = userSettings();
		if (known) setUserSettings({ ...known, curiusSync: undefined });
	}

	async searchFriends(query: string): Promise<Friend[]> {
		const response = await request({ type: "SEARCH_FRIENDS", query });
		return failed(response) ? [] : response.friends;
	}

	toggleNotes(visible: boolean): void {
		setNotesVisible(visible);
		void browser.storage.sync.set({ [NOTES_VISIBLE_KEY]: visible });
	}

	private reportFailure(
		action: string,
		code: ErrorCode,
		retry: () => Promise<void>
	): void {
		if (code === "unauthenticated") {
			setToast({
				message: `Sign in to ${action}.`,
				actions: [{ label: "Sign in", run: this.signIn }],
			});
			return;
		}
		const prefix = code === "offline" ? "You're offline. " : "";
		setToast({
			message: `${prefix}Couldn't ${action}.`,
			actions: [
				{
					label: "Retry",
					run: () => {
						setToast(null);
						void retry();
					},
				},
			],
		});
	}

	// ─── For the popup ───────────────────────────────────

	describePage(): PageHighlight[] {
		const placed = this.manager.getPlaced().map(({ highlight }) => highlight);
		const placedIds = new Set(placed.map(({ id }) => id));
		const rest = this.manager.getAll().filter(({ id }) => !placedIds.has(id));
		return [...placed, ...rest].map((highlight) => {
			const { text, userId } = detailsOf(highlight);
			return {
				id: highlight.id,
				text,
				isOwn: userId !== null && userId === currentUserId(),
				anchored: placedIds.has(highlight.id),
			};
		});
	}
}
