import type { Message } from "../utils/messages";

import { onAuthChange } from "../utils/auth-state";
import { WEB_URL } from "../utils/env";
import { isErrorResponse, sendMessage } from "../utils/messages";
import { sessionTokenOf } from "../utils/session-cookie";

/** Where the web app's Better-Auth client keeps its session. */
const COOKIE_KEY = "better-auth_cookie";
const SESSION_DATA_KEY = "better-auth_session_data";

const CHECK_INTERVAL_MS = 1000;

/** Turn a request from the web app into the message it stands for. */
function toMessage(request: Record<string, unknown>): Message | null {
	switch (request.type) {
		case "CURIUS_SEEN":
		case "CURIUS_CANCEL":
			return { type: request.type };
		case "CURIUS_START":
			return {
				type: "CURIUS_START",
				switchAccount: request.switchAccount === true,
			};
		case "SETTINGS_CHANGED":
			// Only a hint. The background asks the server what they are now.
			return { type: "SYNC_USER_SETTINGS" };
		default:
			return null;
	}
}

/**
 * Connects the Gloss web app to the extension. It shares sign-in and sign-out
 * in both directions, and answers requests the web app posts to its window.
 */
export default defineContentScript({
	// Match patterns can't be read from the environment here. Release builds
	// drop localhost in `wxt.config.ts`, and the exact origin is checked below.
	matches: ["https://gloss.space/*", "http://localhost/*"],
	runAt: "document_start",
	main(ctx) {
		if (location.origin !== WEB_URL) return;

		ctx.addEventListener(window, "message", (event) => {
			if (event.source !== window || event.origin !== WEB_URL) return;
			const data = event.data as Record<string, unknown> | null;
			if (data?.source !== "gloss-web" || typeof data.type !== "string") return;
			const { type, requestId } = data;

			const reply = (result: unknown) => {
				window.postMessage(
					{ source: "gloss-ext", requestId, type, result },
					WEB_URL
				);
			};
			if (type === "PING") {
				reply({ ok: true });
				return;
			}
			const request = toMessage(data);
			if (request) void forward(request, reply);
		});

		// An account used in a private window stays there, and signing out of the
		// extension doesn't end it either.
		if (browser.extension.inIncognitoContext) return;

		// `storage` events don't fire in the page that made the change, and that
		// is the page where people sign in, so compare the session token.
		let known: string | null = null;
		let syncing = false;
		async function shareSession() {
			if (syncing) return;
			const cookie = localStorage.getItem(COOKIE_KEY);
			const token = sessionTokenOf(cookie);
			if (token === known) return;
			syncing = true;
			try {
				// `known` starts empty, so arriving without a session sends
				// nothing. Losing one while the page is open is a sign-out.
				const response =
					token && cookie
						? await sendMessage({ type: "SYNC_SESSION", cookie })
						: await sendMessage({ type: "WEB_SIGNED_OUT" });
				if (!isErrorResponse(response)) known = token;
			} catch {
				// The worker was restarting. The next check tries again.
			} finally {
				syncing = false;
			}
		}
		void shareSession();
		ctx.setInterval(shareSession, CHECK_INTERVAL_MS);

		const stopListening = onAuthChange((userId) => {
			if (userId !== null) return;
			if (!sessionTokenOf(localStorage.getItem(COOKIE_KEY))) return;
			// Signed out from the extension. The session has already ended on the
			// server, so the page would only fail on its next request.
			known = null;
			localStorage.removeItem(COOKIE_KEY);
			localStorage.removeItem(SESSION_DATA_KEY);
			location.reload();
		});
		ctx.onInvalidated(stopListening);
	},
});

async function forward(request: Message, reply: (result: unknown) => void) {
	try {
		reply(await sendMessage(request));
	} catch (error) {
		reply({ error: error instanceof Error ? error.message : "Failed" });
	}
}
