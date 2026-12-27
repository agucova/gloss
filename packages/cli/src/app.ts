import { buildApplication, buildRouteMap } from "@stricli/core";

import { authRoutes } from "./commands/auth/index.js";
import { bookmarksListCommand } from "./commands/bookmarks.js";
import { highlightsListCommand } from "./commands/highlights.js";
import { mcpCommand } from "./commands/mcp.js";
import { searchCommand } from "./commands/search.js";
import { tagsListCommand } from "./commands/tags.js";
import { VERSION } from "./lib/version.js";

const routes = buildRouteMap({
	routes: {
		auth: authRoutes,
		search: searchCommand,
		highlights: highlightsListCommand,
		bookmarks: bookmarksListCommand,
		tags: tagsListCommand,
		mcp: mcpCommand,
	},
	docs: {
		brief: "Gloss CLI - Access your highlights, bookmarks, and comments",
	},
});

export const app = buildApplication(routes, {
	name: "gloss",
	scanner: { caseStyle: "allow-kebab-for-camel" },
	documentation: { caseStyle: "convert-camel-to-kebab" },
	versionInfo: {
		currentVersion: VERSION,
	},
});
