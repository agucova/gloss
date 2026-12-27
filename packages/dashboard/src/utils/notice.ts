import {
	type PauseCause,
	pauseNotice,
	REFUSED_NOTICE,
} from "@gloss/curius/copy";

/** The parts of `curius.getConnectionStatus` a notice depends on. */
export interface CuriusStatus {
	connected: boolean;
	lastImportStatus?: string;
	linksProcessed?: number;
	expectedLinks?: number;
	/** Whether Gloss can currently save to Curius at all. */
	savingToCurius?: boolean;
	/** The user's answer to that, or null if they haven't been asked. */
	sendNewSaves?: boolean | null;
	sync?: {
		state: "ok" | "not_permitted" | PauseCause;
		waiting: number;
		/** How many of those are removals, so still public on Curius. */
		removing?: number;
		since?: number | null;
	};
}

export interface Notice {
	text: string;
	link?: { label: string; href: string };
	/** Set when the reader is being asked to allow saving to Curius. */
	asksToSend?: boolean;
	/** Present when it can be dismissed; the same key means the same notice. */
	dismissKey?: string;
}

function importText(done = 0, expected?: number): string {
	if (expected) {
		return `Bringing over your library: ${Math.min(done, expected)} of ${expected} pages`;
	}
	if (done > 0) {
		return `Bringing over your library: ${done} ${done === 1 ? "page" : "pages"}`;
	}
	return "Bringing over your library…";
}

/** The one line worth showing about Curius: import, question, then pause. */
export function curiusNotice(
	status: CuriusStatus | undefined,
	dismissedKey: string | null
): Notice | undefined {
	if (!status?.connected) return undefined;
	if (status.lastImportStatus === "running") {
		return { text: importText(status.linksProcessed, status.expectedLinks) };
	}
	// Only an explicit null means "not asked"; a missing field must never
	// prompt someone to publish their saves.
	if (status.savingToCurius && status.sendNewSaves === null) {
		return {
			text: "New saves can go to your Curius too, where anyone can see them.",
			asksToSend: true,
		};
	}
	const { sync } = status;
	if (!sync || sync.state === "ok") return undefined;
	// A removal starting to wait is news, even to someone who dismissed this.
	const removals = sync.removing ? ":removing" : "";
	const dismissKey = `${sync.state}:${sync.since ?? ""}${removals}`;
	if (dismissKey === dismissedKey) return undefined;
	if (sync.state === "not_permitted")
		return { text: REFUSED_NOTICE, dismissKey };
	return {
		...pauseNotice({
			cause: sync.state,
			waiting: sync.waiting,
			removing: sync.removing,
		}),
		dismissKey,
	};
}
