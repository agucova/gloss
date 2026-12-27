import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";
import { useEffect } from "react";

import { sendToExtension } from "@/lib/extension-bridge";

/**
 * Tells the extension when the account's settings change, so that pages open
 * in other tabs follow at once. Watching the settings, rather than each control
 * that changes them, also covers changes from another device. Render only while
 * signed in.
 */
export function ExtensionSettingsSync() {
	const settings = useQuery(api.users.getSettings);
	const version = settings ? JSON.stringify(settings) : null;

	useEffect(() => {
		if (version) void sendToExtension({ type: "SETTINGS_CHANGED" });
	}, [version]);

	return null;
}
