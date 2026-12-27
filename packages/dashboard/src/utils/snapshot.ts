import type { HomeSnapshot } from "../types";

const KEY = "gloss:home";
const VERSION = 2;

/**
 * Last rendered home content, kept so a new tab paints it immediately instead
 * of waiting on the service worker and the network. `localStorage` because it
 * is the only storage readable before the first render.
 */
export function readSnapshot(): HomeSnapshot | null {
	try {
		const raw = localStorage.getItem(KEY);
		if (!raw) return null;
		const parsed = JSON.parse(raw) as { version?: number } & HomeSnapshot;
		if (parsed.version !== VERSION || !Array.isArray(parsed.stream))
			return null;
		return parsed;
	} catch {
		return null;
	}
}

export function writeSnapshot(snapshot: HomeSnapshot): void {
	try {
		localStorage.setItem(
			KEY,
			JSON.stringify({ version: VERSION, ...snapshot })
		);
	} catch {
		// Storage full or blocked: the next tab simply loads from the network.
	}
}

export function clearSnapshot(): void {
	try {
		localStorage.removeItem(KEY);
	} catch {}
}
