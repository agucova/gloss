/**
 * Reports the system color scheme to the background worker, which has no
 * `matchMedia` of its own. Chrome only.
 */

const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");

/** The change event does not always fire in an offscreen document. */
const RECHECK_MS = 5000;

let reported: boolean | null = null;

async function report(): Promise<void> {
	const dark = mediaQuery.matches;
	if (dark === reported) return;
	reported = dark;
	try {
		await chrome.runtime.sendMessage({ type: "COLOR_SCHEME", dark });
	} catch {
		reported = null;
	}
}

mediaQuery.addEventListener("change", report);
setInterval(report, RECHECK_MS);
void report();
