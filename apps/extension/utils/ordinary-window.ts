/**
 * Open a page in an ordinary window, bringing one forward if there is one.
 * For signing in and connecting accounts: the extension has one account for
 * the whole browser, so it takes no part in what happens in a private window.
 */
export async function openInOrdinaryWindow(url: string): Promise<void> {
	const windows = await browser.windows.getAll({ windowTypes: ["normal"] });
	const existing = windows.find(({ incognito }) => !incognito);
	if (existing?.id === undefined) {
		await browser.windows.create({ url, incognito: false });
		return;
	}
	await browser.tabs.create({ url, windowId: existing.id });
	await browser.windows.update(existing.id, { focused: true });
}
