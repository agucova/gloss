/**
 * Who is signed in to the extension, as every surface sees it.
 *
 * The background worker is the only writer. It keeps this record in
 * `storage.local`, whose change events reach the popup, the homepage and every
 * content script, so signing in or out anywhere updates them all without a
 * reload. The record holds no credential.
 */

export interface AuthRecord {
	userId: string;
	name: string;
}

const AUTH_STATE_KEY = "gloss.auth";

export async function readAuthRecord(): Promise<AuthRecord | null> {
	const stored = await browser.storage.local.get(AUTH_STATE_KEY);
	return (stored[AUTH_STATE_KEY] as AuthRecord | undefined) ?? null;
}

export async function writeAuthRecord(
	record: AuthRecord | null
): Promise<void> {
	if (record) {
		await browser.storage.local.set({ [AUTH_STATE_KEY]: record });
	} else {
		await browser.storage.local.remove(AUTH_STATE_KEY);
	}
}

/**
 * Run `callback` with the new user id, or null, whenever the signed-in user
 * changes. Returns a function that stops listening.
 */
export function onAuthChange(
	callback: (userId: string | null) => void
): () => void {
	const listener = (
		changes: Record<string, { oldValue?: unknown; newValue?: unknown }>,
		area: string
	) => {
		const change = changes[AUTH_STATE_KEY];
		if (area !== "local" || !change) return;
		const previous = (change.oldValue as AuthRecord | undefined)?.userId;
		const next = (change.newValue as AuthRecord | undefined)?.userId;
		if (previous !== next) callback(next ?? null);
	};
	browser.storage.onChanged.addListener(listener);
	return () => browser.storage.onChanged.removeListener(listener);
}
