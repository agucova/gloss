/**
 * Hands the user's Curius login to our server, which does everything else.
 *
 * The session cookie is read only after the user presses Connect. It is sent
 * once and never stored, logged, or given to a page.
 */

import { type CuriusSession, isSessionCookie } from "@gloss/curius/session";

import type { MessageResponse } from "../utils/messages";

import { api, createConvexClient } from "../utils/api";
import { ensureAuth } from "./convex";

const CURIUS_URL = "https://curius.app";
const LOGIN_URL = `${CURIUS_URL}/login`;
/** How long to watch for a login after the user pressed Connect. */
const LOGIN_WINDOW_MS = 10 * 60 * 1000;

/** Where Chrome and Firefox keep the cookies of private windows. */
const PRIVATE_COOKIES = new Set(["1", "firefox-private"]);

const ATTEMPT_KEY = "curius.attempt";
const SEEN_KEY = "curius.seen";

/** A connection waiting for the user to log in to Curius. */
interface Attempt {
	expiresAt: number;
	/** The Gloss tab to go back to. */
	returnTo?: number;
	/**
	 * Fingerprint of the login that was there before, and wasn't wanted.
	 * Curius may write the same one again.
	 */
	rejected?: string;
}

type StartResult = MessageResponse<"CURIUS_START">;

/** The server verifies the login with Curius before it answers. */
const client = createConvexClient(30_000);

async function readAttempt(): Promise<Attempt | null> {
	const stored = await browser.storage.session.get(ATTEMPT_KEY);
	const attempt = stored[ATTEMPT_KEY] as Attempt | undefined;
	return attempt && attempt.expiresAt > Date.now() ? attempt : null;
}

export async function endAttempt(): Promise<void> {
	await browser.storage.session.remove(ATTEMPT_KEY);
}

export async function wasSeen(): Promise<boolean> {
	return (await browser.storage.local.get(SEEN_KEY))[SEEN_KEY] === true;
}

/**
 * Connect, or reconnect after a login has ended. Without a usable login this
 * opens Curius and finishes by itself once the user has logged in there.
 */
export async function startConnect(
	switchAccount: boolean,
	senderTabId: number | undefined
): Promise<StartResult> {
	// First, because Chrome only allows this while handling a click. It shows
	// no prompt. In Firefox it needs a click on a page of our own, so there
	// the permission is part of the manifest.
	if (
		import.meta.env.CHROME &&
		!(await browser.permissions.request({ permissions: ["cookies"] }))
	) {
		return { error: "failed" };
	}
	watchForLogin();
	await endAttempt();

	const session = await findSession();
	if (session && !switchAccount) {
		const result = await submit(session);
		if (!("error" in result) || result.error !== "login") return result;
	} else if ((await ensureAuth()).kind !== "token") {
		return { error: "signed_out" };
	}

	const attempt: Attempt = {
		expiresAt: Date.now() + LOGIN_WINDOW_MS,
		returnTo: senderTabId,
		...(session && { rejected: await fingerprint(session) }),
	};
	await browser.storage.session.set({ [ATTEMPT_KEY]: attempt });
	// Someone switching accounts has to log out first, on the site itself.
	await browser.tabs.create({ url: switchAccount ? CURIUS_URL : LOGIN_URL });
	return { waiting: true };
}

async function findSession(): Promise<CuriusSession | null> {
	const cookies = await browser.cookies.getAll({ url: CURIUS_URL });
	const cookie = cookies.find(({ name }) => isSessionCookie(name));
	return cookie ? toSession(cookie) : null;
}

function toSession(cookie: {
	name: string;
	value: string;
	expirationDate?: number;
}): CuriusSession {
	const { name, value, expirationDate } = cookie;
	return {
		name,
		value,
		...(expirationDate && { expiresAt: Math.round(expirationDate * 1000) }),
	};
}

async function submit(session: CuriusSession): Promise<StartResult> {
	const auth = await ensureAuth();
	if (auth.kind !== "token") {
		return { error: auth.kind === "unreachable" ? "failed" : "signed_out" };
	}
	client.setAuth(auth.token);
	try {
		return await client.action(api.curius.beginConnect, { session });
	} catch {
		// Not logged: Convex errors can quote the arguments of the call.
		console.error("[Gloss] Could not hand over the Curius login");
		return { error: "failed" };
	}
}

async function fingerprint(session: CuriusSession): Promise<string> {
	const bytes = new TextEncoder().encode(session.value);
	const digest = await crypto.subtle.digest("SHA-256", bytes);
	return [...new Uint8Array(digest)].join(",");
}

let finishing = false;

async function finishAttempt(session: CuriusSession): Promise<void> {
	if (finishing) return;
	finishing = true;
	try {
		const attempt = await readAttempt();
		if (!attempt || attempt.rejected === (await fingerprint(session))) return;
		const result = await submit(session);
		if ("error" in result) return;
		await endAttempt();
		if (attempt.returnTo !== undefined) {
			await browser.tabs
				.update(attempt.returnTo, { active: true })
				.catch(() => {});
		}
	} finally {
		finishing = false;
	}
}

let watching = false;

/**
 * Notice a Curius login. Called when the worker starts, so that a login can
 * wake it, and again once the permission has been granted. Cookies are ignored
 * unless an attempt is waiting.
 */
export function watchForLogin(): void {
	// Without the permission, the API doesn't exist.
	if (watching || !browser.cookies) return;
	watching = true;
	browser.cookies.onChanged.addListener(({ cookie, removed }) => {
		const isCurius = cookie.domain.replace(/^\./, "") === "curius.app";
		if (removed || !isCurius || !isSessionCookie(cookie.name)) return;
		if (PRIVATE_COOKIES.has(cookie.storeId)) return;
		void finishAttempt(toSession(cookie));
	});
}
