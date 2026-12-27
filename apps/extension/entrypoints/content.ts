import "../content-ui/highlight-styles.css";
import type { TabMessage } from "../utils/messages";

import {
	isSiteEnabled,
	onSiteEnabledChange,
} from "../content-ui/domain-settings";
import { PageController } from "../content-ui/page-controller";
import { WEB_URL } from "../utils/env";
import { extractPageMetadata } from "../utils/metadata";
import { isPrivatePage } from "../utils/private-page";

export default defineContentScript({
	matches: ["<all_urls>"],
	runAt: "document_idle",
	async main(ctx) {
		// Gloss's own pages show highlights in their own way.
		if (location.origin === new URL(WEB_URL).origin) return;
		// Nothing can be saved for these, so offering to highlight would mislead.
		if (isPrivatePage(location.href)) return;

		let page: PageController | null = null;
		const setEnabled = (enabled: boolean) => {
			if (enabled === (page !== null)) return;
			page?.stop();
			page = enabled ? new PageController() : null;
		};

		const answer = (message: TabMessage) => {
			switch (message.type) {
				case "GET_PAGE_METADATA":
					return { metadata: extractPageMetadata() };
				case "GET_PAGE_HIGHLIGHTS":
					return page?.describe() ?? { highlights: [], incomplete: false };
				case "SCROLL_TO_HIGHLIGHT":
					return { ok: page?.reveal(message.id) ?? false };
				case "SET_SITE_ENABLED":
					setEnabled(message.enabled);
					return { ok: true };
				default:
					return undefined;
			}
		};
		const onMessage = (
			message: TabMessage,
			_sender: unknown,
			sendResponse: (response: unknown) => void
		) => {
			const response = answer(message);
			if (response) sendResponse(response);
			return undefined;
		};

		browser.runtime.onMessage.addListener(onMessage);
		const stopWatchingSite = onSiteEnabledChange(setEnabled);
		ctx.onInvalidated(() => {
			browser.runtime.onMessage.removeListener(onMessage);
			stopWatchingSite();
			setEnabled(false);
		});

		setEnabled(await isSiteEnabled());
	},
});
