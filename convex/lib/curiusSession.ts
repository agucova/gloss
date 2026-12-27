import { type CuriusSession, isSessionCookie } from "@gloss/curius/session";

/**
 * Encryption of stored Curius sessions.
 *
 * A session lets its holder act as the user on Curius, so it is treated like a
 * password: sealed with a key that exists only in the deployment's environment
 * and opened only inside internal actions (lib/curiusTransport.ts).
 *
 * CURIUS_SESSION_KEYS holds `version:key` pairs separated by commas, each key
 * 32 random bytes in base64. The last one seals; all of them open. To rotate,
 * append a new version, run curiusSessions:resealAll, then drop the old one.
 */

export interface SealedSession {
	keyVersion: string;
	iv: ArrayBuffer;
	ciphertext: ArrayBuffer;
}

const COOKIE_NAME = /^[\w.-]{1,100}$/;
/** What a cookie value may contain, so it can't smuggle in another header. */
const COOKIE_VALUE = /^[\x21\x23-\x2b\x2d-\x3a\x3c-\x5b\x5d-\x7e]{8,4096}$/;

export function isUsableSession({ name, value }: CuriusSession): boolean {
	return (
		COOKIE_NAME.test(name) && isSessionCookie(name) && COOKIE_VALUE.test(value)
	);
}

/** Read a session from untrusted input. Null, and no details, if unusable. */
export function readSession(input: unknown): CuriusSession | null {
	if (typeof input !== "object" || input === null) return null;
	const { name, value } = input as Record<string, unknown>;
	if (typeof name !== "string" || typeof value !== "string") return null;
	const session = { name, value };
	return isUsableSession(session) ? session : null;
}

function readKeys(): { version: string; key: string }[] {
	return (process.env.CURIUS_SESSION_KEYS ?? "")
		.split(",")
		.map((entry) => entry.trim())
		.filter(Boolean)
		.map((entry) => {
			const separator = entry.indexOf(":");
			return {
				version: entry.slice(0, separator),
				key: entry.slice(separator + 1),
			};
		});
}

export function currentKeyVersion(): string {
	const current = readKeys().at(-1);
	if (!current) throw new Error("CURIUS_SESSION_KEYS is not set");
	return current.version;
}

function importKey(version: string): Promise<CryptoKey> {
	const entry = readKeys().find((k) => k.version === version);
	if (!entry) throw new Error("No key for this Curius session");
	const bytes = Uint8Array.from(atob(entry.key), (c) => c.charCodeAt(0));
	if (bytes.length !== 32) {
		throw new Error("CURIUS_SESSION_KEYS must hold 32-byte keys");
	}
	return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, [
		"encrypt",
		"decrypt",
	]);
}

/** Ties a sealed session to its owner, so a row moved to another user fails. */
const boundTo = (userId: string, version: string) =>
	new TextEncoder().encode(`gloss:curius-session:${version}:${userId}`);

export async function sealSession(
	userId: string,
	{ name, value }: CuriusSession
): Promise<SealedSession> {
	const keyVersion = currentKeyVersion();
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const ciphertext = await crypto.subtle.encrypt(
		{ name: "AES-GCM", iv, additionalData: boundTo(userId, keyVersion) },
		await importKey(keyVersion),
		new TextEncoder().encode(JSON.stringify({ name, value }))
	);
	return { keyVersion, iv: iv.buffer, ciphertext };
}

export async function openSession(
	userId: string,
	{ keyVersion, iv, ciphertext }: SealedSession
): Promise<CuriusSession> {
	const opened = await crypto.subtle.decrypt(
		{
			name: "AES-GCM",
			iv: new Uint8Array(iv),
			additionalData: boundTo(userId, keyVersion),
		},
		await importKey(keyVersion),
		ciphertext
	);
	return JSON.parse(new TextDecoder().decode(opened)) as CuriusSession;
}
