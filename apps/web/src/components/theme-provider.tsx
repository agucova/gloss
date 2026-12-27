import { api } from "@convex/_generated/api";
import { useMutation, useQuery } from "convex/react";
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { errorMessage } from "@/lib/errors";

export type ThemeChoice = "light" | "dark" | "system";

/** Also read by the pre-paint script in `index.html`. */
const STORAGE_KEY = "vite-ui-theme";
const DARK_QUERY = "(prefers-color-scheme: dark)";

const listeners = new Set<() => void>();

function readStoredTheme(): ThemeChoice {
	try {
		const stored = localStorage.getItem(STORAGE_KEY);
		if (stored === "light" || stored === "dark") return stored;
	} catch {
		// Storage can be blocked; the system preference still applies.
	}
	return "system";
}

let currentTheme = readStoredTheme();

function resolveTheme(theme: ThemeChoice): "light" | "dark" {
	if (theme !== "system") return theme;
	return window.matchMedia(DARK_QUERY).matches ? "dark" : "light";
}

function applyTheme() {
	const resolved = resolveTheme(currentTheme);
	const root = document.documentElement;
	root.classList.toggle("dark", resolved === "dark");
	root.style.colorScheme = resolved;
}

function notify() {
	applyTheme();
	for (const listener of listeners) listener();
}

function setTheme(next: ThemeChoice) {
	if (next === currentTheme) return;
	currentTheme = next;
	try {
		localStorage.setItem(STORAGE_KEY, next);
	} catch {
		// The choice still holds for this page view.
	}
	notify();
}

// The theme belongs to the document rather than to a React tree, so it is
// applied as this module loads, before the first render.
applyTheme();
window.matchMedia(DARK_QUERY).addEventListener("change", notify);
window.addEventListener("storage", (event) => {
	if (event.key !== STORAGE_KEY) return;
	currentTheme = readStoredTheme();
	notify();
});

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

export function useTheme() {
	const theme = useSyncExternalStore(subscribe, () => currentTheme);
	const resolvedTheme = useSyncExternalStore(subscribe, () =>
		resolveTheme(currentTheme)
	);
	return { theme, resolvedTheme };
}

/** Adopts the account's saved theme. Render only while signed in. */
export function ThemeSync() {
	const preference = useQuery(api.users.getSettings)?.themePreference;

	// Keyed on the server value alone: reacting to local changes as well would
	// undo a fresh choice before its mutation lands.
	useEffect(() => {
		if (preference) setTheme(preference);
	}, [preference]);

	return null;
}

export function useSyncedTheme() {
	const { theme } = useTheme();
	const updateSettings = useMutation(
		api.users.updateSettings
	).withOptimisticUpdate((store, args) => {
		const settings = store.getQuery(api.users.getSettings, {});
		if (!settings || !args.themePreference) return;
		store.setQuery(
			api.users.getSettings,
			{},
			{ ...settings, themePreference: args.themePreference }
		);
	});

	const setSyncedTheme = useCallback(
		async (next: ThemeChoice) => {
			setTheme(next);
			try {
				await updateSettings({ themePreference: next });
			} catch (error) {
				toast.error(errorMessage(error, "Couldn't save your theme."));
			}
		},
		[updateSettings]
	);

	return { theme, setTheme: setSyncedTheme };
}
