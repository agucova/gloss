/**
 * The extension's Better-Auth session. Background worker only.
 *
 * The web app keeps its session in its own localStorage and sends it in a
 * `Better-Auth-Cookie` header, so for most sign-in methods no cookie exists
 * that the extension could pick up by itself. The web app's page hands its
 * session over instead (`entrypoints/web-bridge.content.ts`), and it is kept
 * here in `storage.local`: a service worker has no localStorage and is
 * suspended after about 30 seconds, so nothing may live only in memory.
 *
 * Both sides share one server session. Signing out on either ends it for both.
 */

import {
	getCookie,
	getSetCookie,
} from "@convex-dev/better-auth/client/plugins";

import { CONVEX_SITE_URL } from "./env";
import { decodeJwtExpiryMs } from "./jwt";
import { sessionTokenOf } from "./session-cookie";

const SESSION_KEY = "gloss.session";
const JWT_KEY = "gloss.convexJwt";

/** Refresh this long before expiry so a request never carries a dying token. */
const JWT_REFRESH_MARGIN_MS = 60_000;

const REQUEST_TIMEOUT_MS = 4500;

export type TokenResult =
	| { kind: "token"; token: string }
	/** The server answered, and there is no session. */
	| { kind: "signed-out" }
	/** No usable answer. The session may well be fine, so keep it. */
	| { kind: "unreachable" };

async function readSession(): Promise<string | null> {
	const stored = await browser.storage.local.get(SESSION_KEY);
	const value = stored[SESSION_KEY];
	return typeof value === "string" ? value : null;
}

async function readJwt(): Promise<string | null> {
	const stored = await browser.storage.session.get(JWT_KEY);
	const value = stored[JWT_KEY];
	return typeof value === "string" ? value : null;
}

function isFresh(jwt: string, margin: number): boolean {
	const expiry = decodeJwtExpiryMs(jwt);
	return expiry !== undefined && expiry - Date.now() > margin;
}

/**
 * Ask Better-Auth for a Convex token using a stored session, or the browser's
 * own cookie when there is none. Magic links and social sign-in do set a
 * cookie on the Convex origin, which covers installing the extension after
 * signing in, with no Gloss tab open.
 */
async function requestToken(
	session: string | null
): Promise<TokenResult & { session?: string }> {
	let response: Response;
	try {
		response = await fetch(`${CONVEX_SITE_URL}/api/auth/convex/token`, {
			signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
			credentials: session ? "omit" : "include",
			headers: session ? { "Better-Auth-Cookie": getCookie(session) } : {},
		});
	} catch {
		return { kind: "unreachable" };
	}
	if (response.status === 401) return { kind: "signed-out" };
	if (!response.ok) return { kind: "unreachable" };

	const body = (await response.json().catch(() => null)) as {
		token?: unknown;
	} | null;
	if (typeof body?.token !== "string") return { kind: "unreachable" };

	const renewed = response.headers.get("set-better-auth-cookie");
	return {
		kind: "token",
		token: body.token,
		session:
			session && renewed
				? getSetCookie(renewed, session)
				: (session ?? undefined),
	};
}

async function store(token: string, session: string | undefined) {
	await browser.storage.session.set({ [JWT_KEY]: token });
	if (session) await browser.storage.local.set({ [SESSION_KEY]: session });
}

export async function clearSession(): Promise<void> {
	await Promise.all([
		browser.storage.local.remove(SESSION_KEY),
		browser.storage.session.remove(JWT_KEY),
	]);
}

let inFlight: Promise<TokenResult> | null = null;

async function loadToken(forceRefresh: boolean): Promise<TokenResult> {
	const cached = await readJwt();
	if (cached && !forceRefresh && isFresh(cached, JWT_REFRESH_MARGIN_MS)) {
		return { kind: "token", token: cached };
	}

	const session = await readSession();
	let result = await requestToken(session);
	if (session && result.kind === "signed-out") {
		// The handed-over session ended. The browser may still hold a newer one.
		result = await requestToken(null);
	}
	if ((await readSession()) !== session) {
		// Signed in or out while this request was in flight: its answer is
		// about a session that is no longer ours.
		return await loadToken(true);
	}

	if (result.kind === "token") {
		await store(result.token, result.session);
		return { kind: "token", token: result.token };
	}
	if (result.kind === "signed-out") {
		await clearSession();
		return result;
	}
	return cached && isFresh(cached, 0)
		? { kind: "token", token: cached }
		: result;
}

/** A valid Convex token. Concurrent callers share one request. */
export function getConvexToken(forceRefresh = false): Promise<TokenResult> {
	inFlight ??= loadToken(forceRefresh).finally(() => {
		inFlight = null;
	});
	return inFlight;
}

/**
 * Adopt the web app's session. It is verified first, so a page left open with
 * an ended session cannot replace a working one. Returns whether the stored
 * session changed.
 */
export async function adoptSession(cookieJson: string): Promise<boolean> {
	const incoming = sessionTokenOf(cookieJson);
	if (!incoming) return false;
	const current = await readSession();
	if (current && sessionTokenOf(current) === incoming) return false;

	const result = await requestToken(cookieJson);
	if (result.kind !== "token") return false;
	await store(result.token, result.session);
	return true;
}

async function requestSignOut(session: string | null): Promise<void> {
	try {
		await fetch(`${CONVEX_SITE_URL}/api/auth/sign-out`, {
			method: "POST",
			body: "{}",
			signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
			credentials: session ? "omit" : "include",
			headers: {
				"Content-Type": "application/json",
				...(session ? { "Better-Auth-Cookie": getCookie(session) } : {}),
			},
		});
	} catch (error) {
		console.warn("[Gloss] Sign-out request failed:", error);
	}
}

/**
 * End the session on the server and forget it. The local copy goes even if
 * the request fails: someone signing out offline must not stay signed in.
 */
export async function endSession(): Promise<void> {
	const session = await readSession();
	await clearSession();
	if (session) await requestSignOut(session);
	// Also expires the cookie a magic link or social sign-in may have left.
	await requestSignOut(null);
}
