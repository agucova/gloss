import { useMutation, useQuery } from "convex/react";
import { useState } from "react";

import { api } from "../../../../convex/_generated/api";
import { curiusNotice, type Notice } from "../utils/notice";

const DISMISSED_KEY = "gloss:dismissed-curius-notice";

function readDismissed(): string | null {
	try {
		return localStorage.getItem(DISMISSED_KEY);
	} catch {
		return null;
	}
}

/** What to say about Curius right now, and how to stop saying it. */
export function useCuriusNotice(live: boolean): {
	notice: Notice | undefined;
	dismiss: () => void;
	/** Answer whether new saves should also go to Curius. */
	answer: (on: boolean) => Promise<void>;
} {
	const status = useQuery(api.curius.getConnectionStatus, live ? {} : "skip");
	const setSendNewSaves = useMutation(api.curius.setSendNewSaves);
	const [dismissed, setDismissed] = useState(readDismissed);
	const notice = curiusNotice(status, dismissed);

	function dismiss() {
		if (!notice?.dismissKey) return;
		setDismissed(notice.dismissKey);
		try {
			localStorage.setItem(DISMISSED_KEY, notice.dismissKey);
		} catch {
			// Still dismissed for as long as this page is open.
		}
	}

	async function answer(on: boolean) {
		try {
			await setSendNewSaves({ on });
		} catch (error) {
			// The question stays up, so it can be answered again.
			console.warn("[Gloss] Could not save the Curius choice:", error);
		}
	}

	return { notice, dismiss, answer };
}
