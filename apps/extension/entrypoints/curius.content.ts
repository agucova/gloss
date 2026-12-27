/** Curius' own note that someone is signed in. It holds no credential. */
const SESSION_MARKER = "curius_has_session";

/**
 * Notices whether someone uses Curius in this browser, so Gloss can offer to
 * bring their library over. It makes no request and changes nothing.
 */
export default defineContentScript({
	matches: ["https://curius.app/*"],
	runAt: "document_idle",
	async main() {
		const seen = localStorage.getItem(SESSION_MARKER) !== null;
		await browser.storage.local.set({ "curius.seen": seen });
	},
});
