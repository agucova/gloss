/**
 * Loads the Satoshi faces the content UI is set in.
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
const FACES = [
	{ file: "/fonts/Satoshi-Regular.woff2", weight: "400" },
	{ file: "/fonts/Satoshi-Medium.woff2", weight: "500" },
	{ file: "/fonts/Satoshi-Bold.woff2", weight: "700" },
] as const;

let fontInjected = false;

export function ensureFontLoaded(): void {
	if (fontInjected) return;
	fontInjected = true;

	for (const face of FACES) {
		try {
			const font = new FontFace(
				"Satoshi",
				`url(${browser.runtime.getURL(face.file)}) format("woff2")`,
				{ weight: face.weight, style: "normal", display: "swap" }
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
			console.warn("[Gloss] Failed to register font:", face.file, error);
		}
	}
}
