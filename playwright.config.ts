import { defineConfig, devices } from "@playwright/test";

/**
 * Convex is hosted, so only the web dev server runs locally. Tests create their
 * own users on the deployment named by VITE_CONVEX_URL, which needs
 * ALLOW_DEV_MINT=true.
 */
export default defineConfig({
	testDir: "e2e",
	globalSetup: "./e2e/global-setup.ts",
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 1 : 0,
	workers: process.env.CI ? 2 : 4,
	reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
	timeout: 45_000,
	expect: { timeout: 10_000 },
	use: {
		...devices["Desktop Chrome"],
		baseURL: "http://localhost:3001",
		trace: "retain-on-failure",
		screenshot: "only-on-failure",
	},
	projects: [
		{ name: "web", testDir: "e2e/web" },
		{ name: "extension", testDir: "e2e/extension" },
		{ name: "cli", testDir: "e2e/cli" },
	],
	webServer: {
		command: "bun run --cwd apps/web dev",
		url: "http://localhost:3001",
		reuseExistingServer: !process.env.CI,
		timeout: 60_000,
	},
});
