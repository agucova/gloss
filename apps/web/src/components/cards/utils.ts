export { formatRelativeTime } from "@gloss/dashboard";

const WWW_REGEX = /^www\./;

export function getDomain(url: string): string {
	try {
		return new URL(url).hostname.replace(WWW_REGEX, "");
	} catch {
		return url;
	}
}

export interface Saved {
	_creationTime: number;
	/** Set for imports, which keep the date they were first saved elsewhere. */
	savedAt?: number;
}

/** When the person saved this, which is also how lists are ordered. */
export function savedTime(item: Saved): number {
	return item.savedAt ?? item._creationTime;
}

/** Where one of the viewer's own items stands on Curius, as the server says. */
export interface CuriusFields {
	importSource?: string;
	toCurius?: boolean;
	curius?: { state: "none" | "waiting" | "sent"; createdByGloss: boolean };
}

/** Its audience leaves Curius out, but a public copy is there all the same. */
export function isStillOnCurius(item: CuriusFields): boolean {
	return item.curius?.state === "sent" && !item.toCurius;
}
