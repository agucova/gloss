import { buildCommand, type CommandContext } from "@stricli/core";
import chalk from "chalk";

import { clearApiKey, loadConfig } from "../../lib/config.js";

export const logoutCommand = buildCommand({
	func(this: CommandContext) {
		if (loadConfig().apiKey) {
			clearApiKey();
			this.process.stdout.write(
				chalk.green("✓ Logged out. API key removed from this computer.\n")
			);
		} else {
			this.process.stdout.write(chalk.yellow("You are not logged in.\n"));
		}
		if (process.env.GLOSS_API_KEY) {
			this.process.stdout.write(
				chalk.yellow("GLOSS_API_KEY is still set in your environment.\n")
			);
		}
	},
	parameters: {},
	docs: {
		brief: "Log out and clear stored credentials",
		fullDescription:
			"Removes the stored API key from ~/.config/gloss/config.json. You will need to log in again to use Gloss CLI.",
	},
});
