/**
 * Keep the toolbar icon legible in light and dark browser themes. Chrome only:
 * Firefox picks the icon itself from `theme_icons` in the manifest.
 */

export function setToolbarIcon(isDark: boolean): void {
	const dir = isDark ? "icon-dark" : "icon";
	void browser.action.setIcon({
		path: {
			16: `${dir}/16.png`,
			32: `${dir}/32.png`,
			48: `${dir}/48.png`,
			128: `${dir}/128.png`,
		},
	});
}

/**
 * Start the offscreen document, which reports the color scheme as soon as it
 * loads and again on every change. It exists only to run
 * `window.matchMedia`, which a service worker has no DOM to call.
 */
export async function watchColorScheme(): Promise<void> {
	try {
		const contexts = await chrome.runtime.getContexts({
			contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
		});
		if (contexts.length > 0) return;
		await chrome.offscreen.createDocument({
			url: "offscreen.html",
			reasons: [chrome.offscreen.Reason.MATCH_MEDIA],
			justification: "Detect prefers-color-scheme for the toolbar icon",
		});
	} catch (error) {
		console.warn("[Gloss] Could not watch the color scheme:", error);
	}
}
