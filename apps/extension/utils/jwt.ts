/** Decode a JWT's payload. Returns null if it is not a JWT. */
function decodePayload(token: string): Record<string, unknown> | null {
	const parts = token.split(".");
	const encoded = parts[1];
	if (parts.length !== 3 || !encoded) return null;
	try {
		const value: unknown = JSON.parse(
			atob(encoded.replace(/-/g, "+").replace(/_/g, "/"))
		);
		return typeof value === "object" && value !== null
			? (value as Record<string, unknown>)
			: null;
	} catch {
		return null;
	}
}

/**
 * Decode a JWT's `exp` claim into epoch milliseconds. Returns `undefined`
 * when the token can't be parsed or carries no expiry.
 */
export function decodeJwtExpiryMs(token: string): number | undefined {
	const exp = decodePayload(token)?.exp;
	return typeof exp === "number" ? exp * 1000 : undefined;
}
