/** Checks that the backend accepts test users and that the CLI is built. */

import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { createUser, deleteUser } from "./fixtures/backend";

export default async function globalSetup() {
	await deleteUser(await createUser("Setup check"));

	const cliDir = fileURLToPath(new URL("../packages/cli", import.meta.url));
	if (!existsSync(resolve(cliDir, "dist/cli.js"))) {
		execSync("bun run build", { cwd: cliDir, stdio: "inherit" });
	}
}
