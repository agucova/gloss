/**
 * Loads the typeface the content UI is set in.
 *
 * The files ship inside the extension and are registered through the
 * FontFace API against `browser.runtime.getURL`, so rendering never depends
 * on a third party. That matters beyond offline behavior: a stylesheet
 * fetched from a font CDN would fire a request carrying this page's URL on
 * every site the user visits, handing their entire browsing history to that
 * host — the opposite of what Gloss promises.
 *
 * Registration goes on `document.fonts` rather than the shadow root because
 * `@font-face` declared inside a shadow tree is not honored; the descriptors
 * are still only referenced by the shadow UI's own `font-family` rules.
 */
const FILES = [
	{ name: "latin", range: "U+0-FF, U+131, U+152-153, U+2000-206F, U+20AC" },
	{ name: "latin-ext", range: "U+100-130, U+132-151, U+154-24F, U+1E00-1EFF" },
] as const;

let fontInjected = false;

export function ensureFontLoaded(): void {
	if (fontInjected) return;
	fontInjected = true;

	for (const { name, range } of FILES) {
		try {
			const font = new FontFace(
				// A name of our own, since the page may use this typeface too.
				"Gloss Instrument Sans",
				`url(${browser.runtime.getURL(`/fonts/instrument-sans/instrument-sans-${name}-wght-normal.woff2`)}) format("woff2")`,
				{ weight: "400 700", unicodeRange: range, display: "swap" }
			);
			void font.load().then(
				(loaded) => {
					document.fonts.add(loaded);
					return undefined;
				},
				// A page whose CSP blocks extension-origin fonts still gets a
				// working UI via the fallback stack in content.css.
				() => undefined
			);
		} catch (error) {
			console.warn("[Gloss] Failed to register font:", name, error);
		}
	}
}
