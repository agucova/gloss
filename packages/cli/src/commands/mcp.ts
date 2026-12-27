import { buildCommand } from "@stricli/core";

export const mcpCommand = buildCommand({
	async func() {
		// Loaded on demand so other commands do not pay for the MCP SDK.
		const { startServer } = await import("../mcp/server.js");
		await startServer();
	},
	parameters: {},
	docs: {
		brief: "Run the MCP server over stdio",
		fullDescription:
			"Runs a local MCP server that lets an MCP client search and list your library. Reads the API key from GLOSS_API_KEY or from 'gloss auth login'.",
	},
});
