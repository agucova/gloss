import { buildCommand, type CommandContext } from "@stricli/core";
import chalk from "chalk";

import { search } from "../lib/api-client.js";
import { loadConfig } from "../lib/config.js";
import {
	describeError,
	OUTPUT_FORMATS,
	parseDate,
	parseLimit,
	parseTypes,
	resolveTagFilter,
} from "../lib/options.js";
import {
	formatJson,
	formatSearchCSV,
	formatSearchMarkdown,
	formatSearchTable,
	type OutputFormat,
} from "../lib/output.js";

interface SearchFlags {
	type?: string[];
	tag?: string;
	url?: string;
	domain?: string;
	after?: string;
	before?: string;
	limit?: number;
	format?: OutputFormat;
	sortBy?: "relevance" | "created";
}

export const searchCommand = buildCommand({
	async func(this: CommandContext, flags: SearchFlags, query: string) {
		try {
			const config = loadConfig();
			const format = flags.format || config.defaultFormat;

			const tagFilter = flags.tag
				? await resolveTagFilter(flags.tag, flags.type)
				: undefined;

			const response = await search({
				query,
				types: tagFilter?.types ?? flags.type,
				tagId: tagFilter?.tagId,
				url: flags.url,
				domain: flags.domain,
				after: flags.after,
				before: flags.before,
				limit: flags.limit,
				sortBy: flags.sortBy,
			});

			if (response.results.length === 0 && format !== "json") {
				this.process.stdout.write(
					chalk.yellow(`No results found for "${query}"\n`)
				);
				return;
			}

			let output: string;
			switch (format) {
				case "json":
					output = formatJson(response);
					break;
				case "csv":
					output = formatSearchCSV(response.results);
					break;
				case "markdown":
					output = formatSearchMarkdown(response.results);
					break;
				case "table":
				default:
					output = formatSearchTable(response.results);
					this.process.stdout.write(
						chalk.dim(
							`\nShowing ${response.results.length} of ${response.meta.total} results\n\n`
						)
					);
					break;
			}

			this.process.stdout.write(`${output}\n`);
		} catch (error) {
			this.process.stderr.write(
				chalk.red(`✗ Search failed: ${describeError(error)}\n`)
			);
			process.exit(1);
		}
	},
	parameters: {
		flags: {
			type: {
				kind: "parsed",
				parse: parseTypes,
				brief: "Filter by type (comma-separated: highlight,bookmark,comment)",
				optional: true,
			},
			tag: {
				kind: "parsed",
				parse: String,
				brief: "Only bookmarks with this tag",
				optional: true,
			},
			url: {
				kind: "parsed",
				parse: String,
				brief: "Only pages whose URL contains this text",
				optional: true,
			},
			domain: {
				kind: "parsed",
				parse: String,
				brief: "Filter by domain (e.g., arxiv.org)",
				optional: true,
			},
			after: {
				kind: "parsed",
				parse: parseDate,
				brief: "Created after date (ISO 8601)",
				optional: true,
			},
			before: {
				kind: "parsed",
				parse: parseDate,
				brief: "Created before date (ISO 8601)",
				optional: true,
			},
			limit: {
				kind: "parsed",
				parse: parseLimit,
				brief: "Maximum results (default: 20)",
				optional: true,
			},
			format: {
				kind: "enum",
				values: OUTPUT_FORMATS,
				brief: "Output format",
				optional: true,
			},
			sortBy: {
				kind: "enum",
				values: ["relevance", "created"],
				brief: "Sort order",
				optional: true,
			},
		},
		aliases: {
			t: "type",
			l: "limit",
			f: "format",
		},
		positional: {
			kind: "tuple",
			parameters: [
				{
					brief: "Search query",
					parse: String,
					placeholder: "query",
				},
			],
		},
	},
	docs: {
		brief: "Search highlights, bookmarks, and comments",
		fullDescription:
			"Full-text search across everything you can see: your highlights, bookmarks and comments, plus highlights and comments that are public or shared by friends. Supports filtering by type, tag, URL, domain, and date range.",
		customUsage: [
			'"machine learning"',
			'"react hooks" --type highlight --format json',
			'"arxiv papers" --domain arxiv.org --after 2024-01-01',
		],
	},
});
