import { applyTheme, getTheme, initTheme, type Theme } from "../../utils/theme";

const KEY = "gloss:theme";

/**
 * Apply the last known theme synchronously, then follow the real setting.
 * Extension storage is asynchronous, which on its own is one white frame too
 * late.
 */
export function applyCachedTheme(): void {
	applyTheme((localStorage.getItem(KEY) as Theme | null) ?? "system");
	void initTheme();
	void rememberTheme();
	browser.storage.onChanged.addListener((changes, area) => {
		if (area === "sync" && changes.theme) {
			localStorage.setItem(
				KEY,
				(changes.theme.newValue as Theme | undefined) ?? "system"
			);
		}
	});
}

async function rememberTheme(): Promise<void> {
	localStorage.setItem(KEY, await getTheme());
}
