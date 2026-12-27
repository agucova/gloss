import { buildCommand, type CommandContext } from "@stricli/core";
import chalk from "chalk";

import { runOAuthFlow } from "../../lib/oauth.js";

export const loginCommand = buildCommand({
	async func(this: CommandContext, flags: { browser: boolean }) {
		try {
			const result = await runOAuthFlow({ openBrowser: flags.browser });

			this.process.stdout.write(
				chalk.green("\n✓ Successfully authenticated!\n")
			);
			this.process.stdout.write(
				`  API key saved with scope: ${chalk.cyan(result.scope)}\n`
			);
			this.process.stdout.write(`  Key ID: ${chalk.dim(result.keyId)}\n\n`);
			this.process.stdout.write(
				chalk.dim("You can now use gloss commands to access your library.\n")
			);
		} catch (error) {
			this.process.stderr.write(
				chalk.red(
					`\n✗ Authentication failed: ${error instanceof Error ? error.message : "Unknown error"}\n`
				)
			);
			process.exit(1);
		}
	},
	parameters: {
		flags: {
			browser: {
				kind: "boolean",
				brief: "Open the sign-in page automatically",
				default: true,
			},
		},
	},
	docs: {
		brief: "Authenticate with Gloss via browser",
		fullDescription:
			"Opens your browser to authenticate with Gloss. After you approve, an API key is saved in ~/.config/gloss/config.json. The approval has to reach this computer, so with --no-browser open the printed address in a browser running here.",
	},
});
