import type { Message } from "./messages";

/**
 * Which surface may send which message.
 *
 * Content scripts run inside pages we do not control. A compromised page
 * process can speak for its content script, so anything that reveals a
 * credential or changes the account is limited to our own pages.
 */

type Surface = "extension-page" | "web-app" | "any-page";

const RESTRICTED: Partial<Record<Message["type"], readonly Surface[]>> = {
	GET_CONVEX_JWT: ["extension-page"],
	SIGN_OUT: ["extension-page"],
	SYNC_SESSION: ["web-app"],
	WEB_SIGNED_OUT: ["web-app"],
	CURIUS_GET_STATUS: ["extension-page"],
	CURIUS_SEEN: ["extension-page", "web-app"],
	CURIUS_START: ["extension-page", "web-app"],
	CURIUS_CANCEL: ["extension-page", "web-app"],
};

export interface Sender {
	url?: string;
	frameId?: number;
}

function surfaceOf(
	sender: Sender,
	extensionOrigin: string,
	webOrigin: string
): Surface {
	let url: URL;
	try {
		url = new URL(sender.url ?? "");
	} catch {
		return "any-page";
	}
	// Compared by prefix: `origin` is "null" for extension schemes in Firefox.
	if (url.href.startsWith(`${extensionOrigin}/`)) return "extension-page";
	// An embedded frame shares its site's origin but not the user's intent.
	if (sender.frameId !== undefined && sender.frameId !== 0) return "any-page";
	if (url.origin === webOrigin) return "web-app";
	return "any-page";
}

export function isAllowedSender(
	type: Message["type"],
	sender: Sender,
	origins: { extension: string; web: string }
): boolean {
	const allowed = RESTRICTED[type];
	if (!allowed) return true;
	return allowed.includes(surfaceOf(sender, origins.extension, origins.web));
}
