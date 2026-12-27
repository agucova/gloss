/**
 * Thin web-side bridge for talking to the Gloss browser extension.
 *
 * The extension's content script runs on the web app's pages (matches
 * `<all_urls>`) and listens for `{source: "gloss-web"}` messages on
 * `window`, relaying them to the background service worker. That gives the
 * web settings page a way to kick off an import or signal a disconnect
 * without needing the extension's ID (which would force either hardcoding
 * per environment or exposing it through the content script at runtime).
 */

type Request =
	| { type: "PING" }
	/** The account's settings are different, so ask the server again. */
	| { type: "SETTINGS_CHANGED" }
	/** Whether a Curius session has been noticed. Contacts nobody. */
	| { type: "CURIUS_SEEN" }
	/** Hands the Curius login to our server. Only ever sent from a click. */
	| ({ type: "CURIUS_START" } & CuriusStartOptions)
	/** Stops waiting for the person to log in to Curius. */
	| { type: "CURIUS_CANCEL" };

export interface CuriusStartOptions {
	/** Open Curius, and wait until a different account is logged in. */
	switchAccount?: true;
}

const START_ERRORS = [
	/** Curius no longer accepts the login. */
	"login",
	"unreachable",
	/** Another Gloss account already uses this Curius account. */
	"taken",
	/** Curius answers in a way we can't read. */
	"changed",
	/** The extension isn't signed in to Gloss. */
	"signed_out",
	/** Asked from a private window, which the extension takes no part in. */
	"private_window",
] as const;

/**
 * - `sent`: our server has the login, and `curius.getPending` the account.
 * - `reconnected`: the same account as before, with nothing to confirm.
 * - `waiting`: Curius's login page is open, and the extension will finish.
 * - `failed`: anything else, including no answer.
 */
export type CuriusStart =
	| "sent"
	| "reconnected"
	| "waiting"
	| "failed"
	| (typeof START_ERRORS)[number];

interface PendingResolver {
	resolve: (value: unknown) => void;
	timer: ReturnType<typeof setTimeout>;
}

const pending = new Map<string, PendingResolver>();
let listenerInstalled = false;

function installListener() {
	if (listenerInstalled || typeof window === "undefined") return;
	listenerInstalled = true;
	window.addEventListener("message", (event) => {
		if (event.source !== window) return;
		const data = event.data as {
			source?: unknown;
			requestId?: string;
			result?: unknown;
		} | null;
		if (!data || data.source !== "gloss-ext") return;
		const id = typeof data.requestId === "string" ? data.requestId : undefined;
		if (!id) return;
		const resolver = pending.get(id);
		if (!resolver) return;
		clearTimeout(resolver.timer);
		pending.delete(id);
		resolver.resolve(data.result ?? null);
	});
}

/**
 * Post a message to the extension. Resolves with the extension's response,
 * or `null` if no response arrived within `timeoutMs` (extension not
 * installed, service worker cold-booting too slowly, etc.).
 */
export function sendToExtension(
	message: Request,
	timeoutMs = 3000
): Promise<unknown | null> {
	if (typeof window === "undefined") return Promise.resolve(null);
	installListener();
	return new Promise((resolve) => {
		const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
		const timer = setTimeout(() => {
			if (pending.delete(requestId)) resolve(null);
		}, timeoutMs);
		pending.set(requestId, { resolve, timer });
		window.postMessage(
			{ ...message, source: "gloss-web", requestId },
			window.location.origin
		);
	});
}

/**
 * Ping the extension to check whether it's installed and responsive. A
 * little slower than a pure "did content script inject a marker" probe but
 * more reliable because MV3 service workers can cold-boot on demand.
 */
export async function pingExtension(timeoutMs = 3000): Promise<boolean> {
	const result = await sendToExtension({ type: "PING" }, timeoutMs);
	return result !== null;
}

function asRecord(value: unknown): Record<string, unknown> {
	return typeof value === "object" && value !== null
		? (value as Record<string, unknown>)
		: {};
}

/**
 * Hand the Curius login to our server. Chrome allows its permission step only
 * during a click, so call this from the handler with nothing awaited before.
 */
export async function startCurius(
	options?: CuriusStartOptions
): Promise<CuriusStart> {
	const result = asRecord(
		await sendToExtension({ type: "CURIUS_START", ...options }, 20_000)
	);
	if (result.waiting === true) return "waiting";
	if (result.ok === true) {
		return result.reconnected === true ? "reconnected" : "sent";
	}
	return START_ERRORS.find((known) => known === result.error) ?? "failed";
}

export async function hasSeenCurius(): Promise<boolean> {
	const result = asRecord(await sendToExtension({ type: "CURIUS_SEEN" }));
	return result.seen === true;
}
