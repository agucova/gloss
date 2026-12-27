import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Isolate config to a fresh temp dir so the test run doesn't pick up the
// developer's real ~/.config/gloss/config.json.
const TMP_CONFIG = mkdtempSync(join(tmpdir(), "gloss-cli-test-"));
process.env.XDG_CONFIG_HOME = TMP_CONFIG;

import {
	ApiError,
	collectPages,
	getCurrentUser,
	listBookmarks,
	listHighlights,
	listTags,
	search,
} from "./api-client";
import { parseDate, parseLimit, parseTypes, resolveTagFilter } from "./options";

const ORIGINAL_FETCH = globalThis.fetch;
let lastRequest: { url: string; init?: RequestInit } | null = null;

function setMockFetch(response: {
	status?: number;
	body: unknown;
	statusText?: string;
}) {
	globalThis.fetch = mock(async (url: string | URL, init?: RequestInit) => {
		lastRequest = { url: url.toString(), init };
		return new Response(JSON.stringify(response.body), {
			status: response.status ?? 200,
			statusText: response.statusText,
			headers: { "Content-Type": "application/json" },
		});
	}) as unknown as typeof globalThis.fetch;
}

beforeEach(() => {
	process.env.GLOSS_API_KEY = "gloss_sk_testkey";
	process.env.GLOSS_API_URL = "https://example.test";
	lastRequest = null;
});

afterEach(() => {
	globalThis.fetch = ORIGINAL_FETCH;
	delete process.env.GLOSS_API_KEY;
	delete process.env.GLOSS_API_URL;
});

describe("api-client authentication", () => {
	test("attaches Bearer header on every request", async () => {
		setMockFetch({ body: { items: [], nextCursor: null } });
		await listHighlights();

		const headers = lastRequest?.init?.headers as Headers;
		expect(headers.get("Authorization")).toBe("Bearer gloss_sk_testkey");
		expect(headers.get("Content-Type")).toBe("application/json");
	});

	test("throws ApiError with status + message on non-2xx responses", async () => {
		setMockFetch({
			status: 401,
			statusText: "Unauthorized",
			body: { error: "Bad API key" },
		});

		try {
			await listHighlights();
			throw new Error("expected listHighlights to reject");
		} catch (err) {
			expect(err).toBeInstanceOf(ApiError);
			expect((err as ApiError).status).toBe(401);
			expect((err as Error).message).toBe("Bad API key");
		}
	});

	test("throws ApiError when no API key is configured", async () => {
		delete process.env.GLOSS_API_KEY;
		globalThis.fetch = mock(async () => {
			throw new Error("should not be called");
		}) as unknown as typeof globalThis.fetch;

		try {
			await listHighlights();
			throw new Error("expected listHighlights to reject");
		} catch (err) {
			expect(err).toBeInstanceOf(ApiError);
			expect((err as ApiError).status).toBe(401);
			expect((err as Error).message).toMatch(/gloss auth login/);
		}
	});
});

describe("URL construction", () => {
	test("search serializes all filter params", async () => {
		setMockFetch({
			body: {
				results: [],
				meta: {
					query: "react",
					mode: "fts",
					semanticSearchUsed: false,
					total: 0,
					limit: 10,
					offset: 0,
					sortBy: "created",
				},
			},
		});

		await search({
			query: "react",
			types: ["highlight", "bookmark"],
			tagId: "tag1",
			domain: "arxiv.org",
			after: "2024-01-01",
			before: "2025-01-01",
			sortBy: "created",
			limit: 10,
		});

		const url = new URL(lastRequest!.url);
		expect(url.origin + url.pathname).toBe("https://example.test/api/search");
		expect(url.searchParams.get("q")).toBe("react");
		expect(url.searchParams.get("types")).toBe("highlight,bookmark");
		expect(url.searchParams.get("tagId")).toBe("tag1");
		expect(url.searchParams.get("domain")).toBe("arxiv.org");
		expect(url.searchParams.get("after")).toBe("2024-01-01");
		expect(url.searchParams.get("before")).toBe("2025-01-01");
		expect(url.searchParams.get("sortBy")).toBe("created");
		expect(url.searchParams.get("limit")).toBe("10");
	});

	test("listHighlights hits /api/highlights/mine with limit", async () => {
		setMockFetch({ body: { items: [], nextCursor: null } });
		await listHighlights({ limit: 25 });

		const url = new URL(lastRequest!.url);
		expect(url.pathname).toBe("/api/highlights/mine");
		expect(url.searchParams.get("limit")).toBe("25");
	});

	test("listBookmarks hits /api/bookmarks", async () => {
		setMockFetch({ body: { items: [], nextCursor: null } });
		await listBookmarks();

		const url = new URL(lastRequest!.url);
		expect(url.pathname).toBe("/api/bookmarks");
	});

	test("listTags hits /api/bookmarks/tags", async () => {
		setMockFetch({ body: { tags: [{ name: "a" }, { name: "b" }] } });
		const { tags } = await listTags(1);

		const url = new URL(lastRequest!.url);
		expect(url.pathname).toBe("/api/bookmarks/tags");
		expect(tags).toHaveLength(1);
	});

	test("getCurrentUser hits /api/users/me", async () => {
		setMockFetch({
			body: {
				id: "u1",
				name: "Test",
				email: "test@example.com",
				image: null,
			},
		});
		const user = await getCurrentUser();

		const url = new URL(lastRequest!.url);
		expect(url.pathname).toBe("/api/users/me");
		expect(user.email).toBe("test@example.com");
	});
});

describe("collectPages", () => {
	test("follows cursors up to the limit", async () => {
		const requests: Array<{ limit?: number; cursor?: string }> = [];
		const result = await collectPages(async (options) => {
			requests.push(options);
			return options.cursor
				? { items: [3], nextCursor: "c2" }
				: { items: [1, 2], nextCursor: "c1" };
		}, 3);
		expect(result).toEqual({ items: [1, 2, 3], nextCursor: "c2" });
		expect(requests).toEqual([
			{ limit: 3, cursor: undefined },
			{ limit: 1, cursor: "c1" },
		]);
	});

	test("stops when the server repeats a cursor", async () => {
		const result = await collectPages(
			async () => ({ items: [1], nextCursor: "same" }),
			10
		);
		expect(result.items).toEqual([1, 1]);
	});
});

describe("option parsing", () => {
	test("rejects values the API would silently ignore", () => {
		expect(parseTypes("highlight, bookmark")).toEqual([
			"highlight",
			"bookmark",
		]);
		expect(() => parseTypes("nonsense")).toThrow(/Unknown type/);
		expect(() => parseDate("notadate")).toThrow(/not a date/);
		expect(() => parseLimit("0")).toThrow(/positive/);
	});

	test("a tag filter resolves the name and narrows to bookmarks", async () => {
		setMockFetch({ body: { tags: [{ id: "t1", name: "pkm" }] } });
		expect(await resolveTagFilter("PKM", undefined)).toEqual({
			tagId: "t1",
			types: ["bookmark"],
		});
		await expect(resolveTagFilter("nope", undefined)).rejects.toThrow(/no tag/);
		await expect(resolveTagFilter("pkm", ["highlight"])).rejects.toThrow(
			/Only bookmarks/
		);
	});
});
