/**
 * A random UUID. Pages share their limits with content scripts, and over plain
 * http that means no `crypto.randomUUID`.
 */
export function randomId(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(16));
	// The version and variant bits of a version 4 UUID.
	bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
	bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
	const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"));
	return [
		hex.slice(0, 4),
		hex.slice(4, 6),
		hex.slice(6, 8),
		hex.slice(8, 10),
		hex.slice(10),
	]
		.map((part) => part.join(""))
		.join("-");
}
