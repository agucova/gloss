import {
	createTmpConfigDir,
	mintTestApiKey,
	spawnCli,
	spawnMcp,
	type SpawnOpts,
} from "../fixtures/cli";
import { addBookmark, addHighlight } from "../fixtures/data";
import { expect, test } from "../fixtures/web";

// Minimal JSON-RPC 2.0 client speaking over the MCP server's stdio transport.
// Keeps this spec free of an extra @modelcontextprotocol/sdk root dependency.
class StdioRpcClient {
	private nextId = 1;
	private pending = new Map<
		number,
		{ resolve: (r: unknown) => void; reject: (e: Error) => void }
	>();
	private buf = "";

	constructor(
		private readonly proc: import("node:child_process").ChildProcess
	) {
		proc.stdout?.setEncoding("utf-8");
		proc.stdout?.on("data", (chunk: string) => {
			this.buf += chunk;
			let newline: number;
			while ((newline = this.buf.indexOf("\n")) !== -1) {
				const line = this.buf.slice(0, newline).trim();
				this.buf = this.buf.slice(newline + 1);
				if (!line) continue;
				let msg: { id?: number; result?: unknown; error?: { message: string } };
				try {
					msg = JSON.parse(line);
				} catch {
					continue;
				}
				if (typeof msg.id !== "number") continue;
				const pending = this.pending.get(msg.id);
				if (!pending) continue;
				this.pending.delete(msg.id);
				if (msg.error)
					pending.reject(new Error(`RPC error: ${msg.error.message}`));
				else pending.resolve(msg.result);
			}
		});
	}

	async call<T = unknown>(
		method: string,
		params: Record<string, unknown> = {}
	): Promise<T> {
		const id = this.nextId++;
		const body = `${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`;
		return new Promise<T>((resolve, reject) => {
			this.pending.set(id, {
				resolve: resolve as (r: unknown) => void,
				reject,
			});
			this.proc.stdin?.write(body, (err) => {
				if (err) {
					this.pending.delete(id);
					reject(err);
				}
			});
			setTimeout(() => {
				if (this.pending.has(id)) {
					this.pending.delete(id);
					reject(new Error(`RPC ${method} timed out after 10s`));
				}
			}, 10_000);
		});
	}

	notify(method: string, params: Record<string, unknown> = {}) {
		const body = `${JSON.stringify({ jsonrpc: "2.0", method, params })}\n`;
		this.proc.stdin?.write(body);
	}
}

for (const [name, spawn] of [
	["gloss-mcp", spawnMcp],
	["gloss mcp", (opts: SpawnOpts) => spawnCli(["mcp"], opts)],
] as const) {
	test(`${name} lists tools and serves the user's library`, async ({
		newUser,
	}) => {
		const ada = await newUser("Ada");
		await addHighlight(
			ada,
			"https://example.com/a",
			"Quokkas are cheerful",
			"private"
		);
		await addBookmark(ada, {
			url: "https://example.com/b",
			title: "A guide to quokkas",
			tags: ["animals"],
		});
		const mcp = spawn({
			apiKey: mintTestApiKey(ada.email),
			configDir: createTmpConfigDir(),
		});
		const rpc = new StdioRpcClient(mcp.proc);
		const callTool = async (tool: string, args: Record<string, unknown>) => {
			const result = await rpc.call<{
				content: Array<{ text: string }>;
				isError?: boolean;
			}>("tools/call", { name: tool, arguments: args });
			return { isError: result.isError, text: result.content[0]?.text ?? "" };
		};

		const { capabilities } = await rpc.call<{
			capabilities?: { tools?: object };
		}>("initialize", {
			protocolVersion: "2025-06-18",
			capabilities: {},
			clientInfo: { name: "gloss-e2e", version: "0.0.0" },
		});
		expect(capabilities?.tools).toBeDefined();
		rpc.notify("notifications/initialized");

		const { tools } = await rpc.call<{ tools: Array<{ name: string }> }>(
			"tools/list"
		);
		expect(tools.map((tool) => tool.name).toSorted()).toEqual([
			"list_bookmarks",
			"list_highlights",
			"list_tags",
			"search",
		]);

		const search = await callTool("search", { query: "quokkas" });
		expect(search.isError).toBeFalsy();
		expect(JSON.parse(search.text).results).toHaveLength(2);

		const tagged = await callTool("search", {
			query: "quokkas",
			tag: "animals",
		});
		expect(JSON.parse(tagged.text).results).toMatchObject([
			{ type: "bookmark", title: "A guide to quokkas" },
		]);

		const unknownTag = await callTool("search", {
			query: "quokkas",
			tag: "nope",
		});
		expect(unknownTag.isError).toBe(true);
		expect(unknownTag.text).toContain('no tag named "nope"');

		const highlights = await callTool("list_highlights", {});
		expect(JSON.parse(highlights.text).items).toMatchObject([
			{ text: "Quokkas are cheerful" },
		]);
		await mcp.kill();
	});
}

test("the MCP server explains a missing API key", async () => {
	const mcp = spawnMcp({ configDir: createTmpConfigDir() });
	expect(await mcp.waitForExit(10_000)).not.toBe(0);
	expect(mcp.stderr()).toContain("No API key configured");
});
