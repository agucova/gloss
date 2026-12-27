/** @jsxImportSource react */
import { useQuery } from "convex/react";
import { useEffect } from "react";

import { api } from "../../../../convex/_generated/api";
import { sendMessage } from "../../utils/messages";

/** Passes on settings changed here or elsewhere to every open page. */
export function SettingsSync() {
	const settings = useQuery(api.users.getSettings);
	const version = settings ? JSON.stringify(settings) : null;

	useEffect(() => {
		if (!version) return;
		sendMessage({ type: "SYNC_USER_SETTINGS" }).catch(() => {
			// The next page to load asks for itself.
		});
	}, [version]);

	return null;
}
