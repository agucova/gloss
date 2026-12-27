// Runs before first paint so dark-mode visitors don't get a white flash.
// The storage key matches src/components/theme-provider.tsx.
(function () {
	let saved;
	try {
		saved = localStorage.getItem("vite-ui-theme");
	} catch {
		// Storage blocked: follow the system.
	}
	const dark =
		saved === "dark" ||
		(saved !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
	const root = document.documentElement;
	root.classList.toggle("dark", dark);
	root.style.colorScheme = dark ? "dark" : "light";
	root.style.background = dark ? "#1a1816" : "#faf8f2";
})();
