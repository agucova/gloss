import { buildCommand, type CommandContext } from "@stricli/core";
import chalk from "chalk";

import { collectPages, listHighlights } from "../lib/api-client.js";
import { loadConfig } from "../lib/config.js";
import { describeError, parseLimit } from "../lib/options.js";
import {
	formatHighlightsCSV,
	formatHighlightsMarkdown,
	formatHighlightsTable,
	formatJson,
	type OutputFormat,
} from "../lib/output.js";

interface ListFlags {
	limit?: number;
	format?: OutputFormat;
}

export const highlightsListCommand = buildCommand({
	async func(this: CommandContext, flags: ListFlags) {
		try {
			const config = loadConfig();
			const format = flags.format || config.defaultFormat;

			const response = await collectPages(listHighlights, flags.limit);

			if (response.items.length === 0 && format !== "json") {
				this.process.stdout.write(chalk.yellow("No highlights found.\n"));
				return;
			}

			let output: string;
			switch (format) {
				case "json":
					output = formatJson(response);
					break;
				case "csv":
					output = formatHighlightsCSV(response.items);
					break;
				case "markdown":
					output = formatHighlightsMarkdown(response.items);
					break;
				case "table":
				default:
					output = formatHighlightsTable(response.items);
					if (response.nextCursor) {
						this.process.stdout.write(
							chalk.dim("\n(More results available)\n\n")
						);
					}
					break;
			}

			this.process.stdout.write(`${output}\n`);
		} catch (error) {
			this.process.stderr.write(
				chalk.red(`✗ Failed to list highlights: ${describeError(error)}\n`)
			);
			process.exit(1);
		}
	},
	parameters: {
		flags: {
			limit: {
				kind: "parsed",
				parse: parseLimit,
				brief: "Maximum results (default: 20)",
				optional: true,
			},
			format: {
				kind: "enum",
				values: ["json", "table", "csv", "markdown"],
				brief: "Output format",
				optional: true,
			},
		},
		aliases: {
			l: "limit",
			f: "format",
		},
	},
	docs: {
		brief: "List your highlights",
		fullDescription:
			"Lists your highlights newest first. Use --format to change output format.",
		customUsage: ["", "--limit 50 --format json"],
	},
});
