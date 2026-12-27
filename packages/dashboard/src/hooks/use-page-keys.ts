import { useEffect } from "react";

const TYPING = "input, textarea, select, [role=textbox], [contenteditable]";

/** `j` and `k` move between pages, whose links Return then opens. */
export function usePageKeys(): void {
	useEffect(() => {
		function onKeyDown(event: KeyboardEvent) {
			const step = { j: 1, k: -1 }[event.key];
			if (!step || event.metaKey || event.ctrlKey || event.altKey) return;
			if (event.target instanceof Element && event.target.closest(TYPING)) {
				return;
			}
			const links = [
				...document.querySelectorAll<HTMLElement>("a[data-page-link]"),
			];
			// From something inside a page, continue from that page.
			const current = document.activeElement
				?.closest("article")
				?.querySelector<HTMLElement>("a[data-page-link]");
			const at = current ? links.indexOf(current) : -1;
			const next = links[Math.max(at + step, 0)];
			if (!next) return;
			event.preventDefault();
			next.focus();
			next.scrollIntoView({ block: "center" });
		}
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, []);
}
