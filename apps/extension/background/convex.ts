import type { ErrorCode, ErrorResponse } from "../utils/messages";

import { api, getConvexClient } from "../utils/api";
import {
	type AuthRecord,
	readAuthRecord,
	writeAuthRecord,
} from "../utils/auth-state";
import {
	adoptSession,
	clearSession,
	endSession,
	getConvexToken,
	type TokenResult,
} from "../utils/session";
import { clearSettingsCache } from "../utils/settings-cache";

const PROFILE_CHECKED_KEY = "gloss.profileCheckedAt";
const PROFILE_TTL_MS = 24 * 60 * 60 * 1000;

/** Drop everything on this device that belongs to whoever was signed in. */
async function forgetUser(): Promise<void> {
	await writeAuthRecord(null);
	await browser.storage.local.remove(PROFILE_CHECKED_KEY);
	await clearSettingsCache();
	// A Curius login must not end up with the next person to sign in here.
	await browser.storage.session.remove("curius.attempt");
}

/** Point the shared client at the current session. */
export async function ensureAuth(forceRefresh = false): Promise<TokenResult> {
	const result = await getConvexToken(forceRefresh);
	const client = getConvexClient();
	if (result.kind === "token") {
		client.setAuth(result.token);
	} else {
		client.clearAuth();
	}
	if (result.kind === "signed-out" && (await readAuthRecord())) {
		await forgetUser();
	}
	return result;
}

/** Load who the session belongs to, and tell every surface if it changed. */
async function refreshProfile(): Promise<AuthRecord | null> {
	const user = await getConvexClient().query(api.users.getMe);
	const previous = await readAuthRecord();
	if (!user) {
		if (previous) await forgetUser();
		return null;
	}
	if (previous && previous.userId !== user._id) await forgetUser();
	const record: AuthRecord = { userId: user._id, name: user.name };
	await browser.storage.local.set({ [PROFILE_CHECKED_KEY]: Date.now() });
	await writeAuthRecord(record);
	return record;
}

export async function getAuthStatus(): Promise<{
	record: AuthRecord | null;
	reachable: boolean;
}> {
	const token = await ensureAuth();
	const known = await readAuthRecord();
	if (token.kind === "unreachable") return { record: known, reachable: false };
	if (token.kind === "signed-out") return { record: null, reachable: true };

	const stored = await browser.storage.local.get(PROFILE_CHECKED_KEY);
	const checkedAt = stored[PROFILE_CHECKED_KEY];
	if (
		known &&
		typeof checkedAt === "number" &&
		Date.now() - checkedAt < PROFILE_TTL_MS
	) {
		return { record: known, reachable: true };
	}
	try {
		return { record: await refreshProfile(), reachable: true };
	} catch (error) {
		console.warn("[Gloss] Could not load the profile:", error);
		return { record: known, reachable: false };
	}
}

export async function syncSession(cookie: string): Promise<void> {
	const changed = await adoptSession(cookie);
	if (!changed && (await readAuthRecord())) return;
	const token = await ensureAuth();
	if (token.kind === "token") await refreshProfile();
}

export async function signOut(): Promise<void> {
	await endSession();
	getConvexClient().clearAuth();
	await forgetUser();
}

/** The web app already ended the shared session, so drop our copy. */
export async function handleWebSignOut(): Promise<void> {
	await clearSession();
	await ensureAuth(true);
}

/** The server marks errors that callers tell apart with a `kind`. */
function kindOf(error: unknown): unknown {
	return (error as { data?: { kind?: unknown } | null }).data?.kind;
}

function errorCode(error: unknown): ErrorCode {
	if (!(error instanceof Error)) return "unknown";
	if (kindOf(error) === "Deleted") return "deleted";
	// `fetch` rejects with TypeError when there is no connection.
	if (error.name === "TimeoutError" || error instanceof TypeError) {
		return "offline";
	}
	return /Authentication required|Unauthenticated/i.test(error.message)
		? "unauthenticated"
		: "unknown";
}

const MESSAGES: Record<Exclude<ErrorCode, "unknown">, string> = {
	offline: "Can't reach Gloss. Check your connection.",
	deleted: "This was deleted in the meantime.",
	unauthenticated: "You're signed out. Sign in again to continue.",
};

export function toErrorResponse(
	operation: string,
	error: unknown
): ErrorResponse {
	const code = errorCode(error);
	console.error(`[Gloss] Could not ${operation}:`, error);
	if (code !== "unknown") return { error: MESSAGES[code], code };
	// `ConvexError` carries text written for people. Other server errors don't.
	const data = (error as { data?: unknown } | null)?.data;
	return {
		error:
			typeof data === "string" ? data : `Couldn't ${operation}. Try again.`,
		code,
	};
}

/**
 * Run a Convex call and turn failure into a message a surface can show. Calls
 * that need an account stop early when there is no session to make them with.
 */
export async function convexCall<T>(
	operation: string,
	fn: () => Promise<T>,
	options: { requireAuth?: boolean } = {}
): Promise<T | ErrorResponse> {
	const token = await ensureAuth();
	if (options.requireAuth !== false && token.kind !== "token") {
		const code = token.kind === "unreachable" ? "offline" : "unauthenticated";
		return { error: MESSAGES[code], code };
	}
	try {
		return await fn();
	} catch (error) {
		return toErrorResponse(operation, error);
	}
}
