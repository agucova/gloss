import { useEffect } from "react";

const ROW = "[data-library-row]";
/** Until a closing dialog has tried to return focus itself. */
const FOCUS_AFTER_MS = 200;

function isBusy(target: EventTarget | null): boolean {
	return (
		(target instanceof HTMLElement &&
			(target.isContentEditable ||
				target.matches("input:not([type=checkbox]), textarea, select"))) ||
		// An open menu or dialog has its own keys.
		document.querySelector("[role=menu], [role=dialog], [role=alertdialog]") !==
			null
	);
}

/**
 * `j` and `k` move between rows, and other keys press the control in the row
 * that names them in `data-key`. Return follows the focused title by itself.
 */
export function useRowShortcuts() {
	useEffect(() => {
		function onKeyDown(event: KeyboardEvent) {
			if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
				return;
			if (isBusy(event.target)) return;
			const rows = [...document.querySelectorAll<HTMLElement>(ROW)];
			const index = rows.findIndex((row) =>
				row.contains(document.activeElement)
			);
			if (event.key === "j" || event.key === "k") {
				const step = event.key === "j" ? 1 : -1;
				const next = rows[index === -1 ? 0 : index + step];
				next?.querySelector<HTMLElement>("[data-row-title]")?.focus();
				next?.scrollIntoView({ block: "nearest" });
			} else if (/^[a-z]$/.test(event.key)) {
				rows[index]
					?.querySelector<HTMLElement>(`[data-key="${event.key}"]`)
					?.click();
			} else {
				return;
			}
			event.preventDefault();
		}
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, []);
}

/**
 * Puts focus back on a row once the bar that held it is gone, so that the keys
 * go on from there. Leaves it alone if it has found another place.
 */
export function returnFocusToRow(urlHash: string | undefined) {
	setTimeout(() => {
		if (document.activeElement !== document.body) return;
		const rows = [...document.querySelectorAll<HTMLElement>(ROW)];
		const row =
			rows.find(({ dataset }) => dataset.libraryRow === urlHash) ?? rows[0];
		row?.querySelector<HTMLElement>("[data-row-title]")?.focus({
			preventScroll: true,
		});
	}, FOCUS_AFTER_MS);
}
