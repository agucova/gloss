import { describe, expect, test } from "bun:test";
import { inspect } from "node:util";

import { CuriusClient, readLibrary } from "./index";

const SESSION = { name: "better-auth.session_token", value: "secret" };

/** Invented data in the shapes Curius returned on 2026-12-27. */
function bookmark(id: number, overrides: Record<string, unknown> = {}) {
	return {
		id,
		note: null,
		notes: [],
		isPinned: false,
		isFavorite: false,
		isToRead: false,
		createdAt: "2025-03-01T12:00:00.000Z",
		link: {
			id: 1000 + id,
			url: `https://example.com/${id}`,
			title: `Page ${id}`,
			snippet: "A snippet",
		},
		tags: [],
		highlights: [],
		viewerSave: null,
		...overrides,
	};
}

interface Input {
	userId?: string;
	page?: number;
	filter?: string;
	[key: string]: unknown;
}

function serve(
	handlers: Record<string, (input: Input, call: number) => unknown>
) {
	const calls: Array<{ procedure: string; input: Input; init: RequestInit }> =
		[];
	const client = new CuriusClient({
		session: SESSION,
		paceMs: 0,
		fetch: async (url, init) => {
			const parsed = new URL(url);
			const procedure = parsed.pathname.replace("/trpc/", "");
			const input = JSON.parse(
				(init.body as string) ?? parsed.searchParams.get("input") ?? "{}"
			);
			calls.push({ procedure, input, init });
			const answer = handlers[procedure]?.(input, calls.length);
			if (answer instanceof Response) return answer;
			return Response.json({ result: { data: answer } });
		},
	});
	return { client, calls };
}

function serveLibrary(
	regular: unknown[],
	toRead: unknown[],
	index?: unknown[]
) {
	const all = [...regular, ...toRead] as Array<ReturnType<typeof bookmark>>;
	return serve({
		"bookmark.listByHandle": ({ filter, page = 0 }) => {
			const list = filter === "toRead" ? toRead : regular;
			return { bookmarks: list.slice(page * 30, (page + 1) * 30) };
		},
		"bookmark.listAllForSearch": () => index ?? all.map(({ link }) => link),
	});
}

describe("CuriusClient", () => {
	test("reads the account", async () => {
		const { client } = serve({
			"user.me": () => ({
				id: "u_1",
				legacyId: 7,
				name: "Robin Example",
				handle: "robin",
				email: "robin@example.com",
			}),
		});
		const account = await client.getAccount();
		expect(account).toEqual({
			id: "u_1",
			legacyId: 7,
			name: "Robin Example",
			handle: "robin",
		});
	});

	test("signed out has its own reason and is not retried", async () => {
		const { client, calls } = serve({
			"user.me": () => new Response("{}", { status: 401 }),
		});
		expect(client.getAccount()).rejects.toMatchObject({
			reason: "login_required",
		});
		expect(calls).toHaveLength(1);
	});

	test("retries a rate limit, then succeeds", async () => {
		const { client, calls } = serve({
			"user.me": (_input, call) =>
				call < 3
					? new Response("", { status: 429 })
					: { id: "u_1", name: "Robin", handle: "robin" },
		});
		expect((await client.getAccount()).handle).toBe("robin");
		expect(calls).toHaveLength(3);
	});

	test("an unrecognized answer fails instead of looking empty", async () => {
		const { client } = serve({ "bookmark.listByHandle": () => ({ rows: [] }) });
		expect(client.getBookmarks("u_1", 0)).rejects.toMatchObject({
			reason: "unexpected_response",
		});
	});
});

describe("the session", () => {
	test("goes along as a cookie, with no origin", async () => {
		const { client, calls } = serve({
			"user.me": () => ({ id: "u_1", name: "Robin", handle: "robin" }),
		});
		await client.getAccount();
		expect(calls[0]?.init.headers).toEqual({
			Cookie: "better-auth.session_token=secret",
		});
	});

	test("is replaced when Curius rotates it", async () => {
		const sent: string[] = [];
		const updates: unknown[] = [];
		const client = new CuriusClient({
			session: SESSION,
			paceMs: 0,
			onSession: (next) => void updates.push(next?.value),
			fetch: (_url, init) => {
				sent.push(new Headers(init.headers).get("cookie") ?? "");
				return Promise.resolve(
					Response.json(
						{ result: { data: [] } },
						{ headers: { "Set-Cookie": `${SESSION.name}=rotated; Path=/` } }
					)
				);
			},
		});
		await client.getSearchIndex("u_1");
		await client.getSearchIndex("u_1");
		expect(updates[0]).toBe("rotated");
		expect(sent[1]).toBe("better-auth.session_token=rotated");
	});

	test("never shows up in an error", async () => {
		const { client } = serve({
			"user.me": () => new Response("", { status: 500 }),
		});
		const error = await client.getAccount().catch((e: unknown) => e);
		expect(inspect(error)).not.toContain("secret");
	});
});

describe("failure reasons", () => {
	const cases = [
		[401, "login_required"],
		[403, "not_permitted"],
		[429, "unreachable"],
		[503, "unreachable"],
		[400, "unexpected_response"],
		[404, "unexpected_response"],
	] as const;
	for (const [status, reason] of cases) {
		test(`${status} means ${reason}`, async () => {
			const { client } = serve({
				"user.me": () => new Response("private details", { status }),
			});
			const error = await client.getAccount().catch((e) => e);
			expect(error.reason).toBe(reason);
			expect(error.message).not.toContain("private");
		});
	}

	test("a dropped connection means unreachable", async () => {
		const client = new CuriusClient({
			session: SESSION,
			paceMs: 0,
			fetch: () => Promise.reject(new TypeError("Failed to fetch")),
		});
		const error = await client.getAccount().catch((e) => e);
		expect(error.reason).toBe("unreachable");
	});
});

describe("writing", () => {
	const page = {
		operationId: "6a1f6c1e-0000-4000-8000-000000000000",
		ownerId: "u_1",
		url: "https://example.com/a",
		title: "A page",
		snippet: "x".repeat(900),
	};
	const reasonOf = async (promise: Promise<unknown>) =>
		await promise.then(
			() => null,
			(error: { reason: string }) => error.reason
		);

	test("saves a new page with the given operation", async () => {
		const { client, calls } = serve({
			"bookmark.getByUrl": () => null,
			"bookmark.create": () => ({ link: { id: 42 } }),
		});
		expect(await client.saveBookmark(page)).toEqual({
			linkId: "42",
			alreadyExisted: false,
		});
		expect(calls[1]?.init.method).toBe("POST");
		expect(calls[1]?.input).toEqual({
			url: page.url,
			submittedUrl: page.url,
			operation: { ownerId: "u_1", id: page.operationId },
			title: "A page",
			snippet: "x".repeat(500),
		});
	});

	test("saves a page that only someone else has saved", async () => {
		const { client } = serve({
			"bookmark.getByUrl": () => ({
				link: { id: 7 },
				bookmark: null,
				highlights: [{ id: 70, text: "a quote", userId: "someone" }],
			}),
			"bookmark.create": () => ({ link: { id: 7 } }),
			"highlight.saveSnippet": () => ({ id: 71 }),
		});
		expect(await client.saveBookmark(page)).toEqual({
			linkId: "7",
			alreadyExisted: false,
		});
		expect(await client.saveHighlight({ ...page, text: "a quote" })).toEqual({
			highlightId: "71",
			alreadyExisted: false,
			createdPage: true,
		});
	});

	describe("deleting a page", () => {
		const savedAt = Date.parse("2026-12-27T10:00:00Z");
		const mine = {
			id: 341,
			createdAt: "2026-12-27T10:00:02Z",
			note: null,
			isFavorite: false,
			isToRead: false,
			tags: [],
		};
		const remove = async (known: unknown) => {
			const { client, calls } = serve({
				"bookmark.getByUrl": () => known,
				"bookmark.delete": () => ({ success: true }),
			});
			const result = await client.deletePage({
				url: page.url,
				ownerId: "u_1",
				savedAt,
			});
			return [result, ...calls.slice(1).map((c) => c.input)];
		};
		const known = (bookmark: unknown, highlights: unknown[] = []) => ({
			link: { id: 7 },
			bookmark,
			highlights,
		});

		test("uses the bookmark's id, not the link's", async () => {
			const others = [{ id: 1, text: "x", userId: "someone" }];
			expect(await remove(known(mine, others))).toEqual([
				"deleted",
				{ id: 341 },
			]);
		});

		test("has nothing to do when it is gone", async () => {
			expect(await remove(null)).toEqual(["gone"]);
			expect(await remove(known(null))).toEqual(["gone"]);
		});

		test("keeps what the user has made their own", async () => {
			for (const kept of [
				known(mine, [{ id: 1, text: "x", userId: "u_1" }]),
				known(mine, [{ odd: true }]),
				known({ ...mine, note: "Mine" }),
				known({ ...mine, tags: [{ id: 1 }] }),
				known({ ...mine, createdAt: "2026-12-27T11:00:00Z" }),
				known({ ...mine, createdAt: "2020-01-01T00:00:00Z" }),
				known({ ...mine, createdAt: null }),
				known({ ...mine, isFavorite: true }),
				known({ ...mine, isToRead: true }),
				// Not being told is no reason to assume there is nothing.
				...["note", "isFavorite", "isToRead", "tags"].flatMap((field) => [
					known({ ...mine, [field]: undefined }),
					known({ ...mine, [field]: 1 }),
				]),
				{ link: { id: 7 }, bookmark: mine },
			]) {
				expect(await remove(kept)).toEqual(["kept"]);
			}
		});
	});

	test("leaves a page alone that is already saved", async () => {
		const { client, calls } = serve({
			"bookmark.getByUrl": () => ({
				link: { id: 7 },
				bookmark: { id: 341 },
				highlights: [],
			}),
		});
		expect(await client.saveBookmark(page)).toEqual({
			linkId: "7",
			alreadyExisted: true,
		});
		expect(calls.map((c) => c.procedure)).toEqual(["bookmark.getByUrl"]);
	});

	test("does not repeat a highlight the page already has", async () => {
		const { client, calls } = serve({
			"bookmark.getByUrl": () => ({
				link: { id: 7 },
				bookmark: { id: 341 },
				highlights: [{ id: 70, text: "a quote", userId: "u_1" }],
			}),
			"highlight.saveSnippet": () => ({ id: 71 }),
		});
		expect(await client.saveHighlight({ ...page, text: "a quote" })).toEqual({
			highlightId: "70",
			alreadyExisted: true,
			createdPage: false,
		});
		expect(await client.saveHighlight({ ...page, text: "another" })).toEqual({
			highlightId: "71",
			alreadyExisted: false,
			createdPage: false,
		});
		expect(
			calls.filter((c) => c.procedure === "highlight.saveSnippet")
		).toHaveLength(1);
	});

	test("does not write if the check beforehand is unreadable", async () => {
		const { client, calls } = serve({
			"bookmark.getByUrl": () => ({ surprise: true }),
		});
		expect(await reasonOf(client.saveBookmark(page))).toBe(
			"unexpected_response"
		);
		expect(calls).toHaveLength(1);
	});

	test("never repeats a failed write by itself", async () => {
		const { client, calls } = serve({
			"bookmark.getByUrl": () => null,
			"bookmark.create": () => new Response("", { status: 503 }),
		});
		expect(await reasonOf(client.saveBookmark(page))).toBe("unreachable");
		expect(calls).toHaveLength(2);
	});

	test("only deletes a highlight that is still there", async () => {
		const remove = async (highlights: unknown[]) => {
			const { client, calls } = serve({
				"bookmark.getByUrl": () => ({
					link: { id: 7 },
					bookmark: null,
					highlights,
				}),
				"highlight.delete": () => ({}),
			});
			await client.deleteHighlight("70", page.url);
			return calls.length === 2;
		};
		const other = { id: 71, text: "x", userId: "u_1" };
		expect(await remove([{ ...other, id: 70 }])).toBe(true);
		expect(await remove([other])).toBe(false);
		expect(await remove([other, { odd: true }])).toBe(true);
	});

	test("refuses an id that isn't one of Curius'", async () => {
		const { client, calls } = serve({});
		expect(await reasonOf(client.deleteHighlight("abc"))).toBe(
			"unexpected_response"
		);
		expect(calls).toHaveLength(0);
	});
});

describe("readLibrary", () => {
	test("pages both lists, since the default one leaves out to-read", async () => {
		const regular = Array.from({ length: 65 }, (_, i) => bookmark(i));
		const toRead = [bookmark(100, { isToRead: true })];
		const { client } = serveLibrary(regular, toRead);
		const library = await readLibrary(client, "u_1");
		expect(library.links).toHaveLength(66);
		expect(library.expected).toBe(66);
		expect(library.dropped).toBe(0);
		expect(library.links.filter((l) => l.toRead).map((l) => l.url)).toEqual([
			"https://example.com/100",
		]);
	});

	test("maps flags, dates, notes and highlights", async () => {
		const { client } = serveLibrary(
			[
				bookmark(1, {
					isFavorite: true,
					note: "Read twice",
					highlights: [{ id: 5, text: "a quote", linkId: 1001, comments: [] }],
				}),
			],
			[]
		);
		const { links } = await readLibrary(client, "u_1");
		expect(links[0]).toEqual({
			url: "https://example.com/1",
			title: "Page 1",
			description: "A snippet",
			note: "Read twice",
			favorite: true,
			toRead: false,
			savedAt: Date.parse("2025-03-01T12:00:00.000Z"),
			highlights: [
				{
					externalId: "5",
					rawHighlight: "a quote",
					leftContext: "",
					rightContext: "",
					createdAt: undefined,
				},
			],
		});
	});

	test("still imports a link that only the search index knows", async () => {
		const missing = {
			id: 9,
			url: "https://example.com/only-in-index",
			title: "Hidden",
			snippet: null,
		};
		const listed = bookmark(1);
		const { client } = serveLibrary([listed], [], [listed.link, missing]);
		const { links, expected } = await readLibrary(client, "u_1");
		expect(links.map((l) => l.url)).toContain(missing.url);
		expect(links).toHaveLength(expected);
	});

	test("counts what it cannot bring over", async () => {
		const { client } = serveLibrary(
			[
				bookmark(1, {
					tags: [{ mystery: 1 }],
					notes: [{ mystery: 1 }, { text: "kept" }],
					highlights: [
						{ id: 1, text: "", comments: [] },
						{ id: 2, text: "kept", comments: [{ mystery: 1 }] },
					],
				}),
				{ id: 2, link: null },
			],
			[],
			[bookmark(1).link]
		);
		const { links, dropped } = await readLibrary(client, "u_1");
		expect(links).toHaveLength(1);
		expect(links[0]?.note).toBe("kept");
		expect(links[0]?.highlights).toHaveLength(1);
		// Bookmark, tag, note, highlight, comment.
		expect(dropped).toBe(5);
	});

	test("stops when the server ignores the page number", async () => {
		const { client, calls } = serve({
			"bookmark.listByHandle": () => ({ bookmarks: [bookmark(1)] }),
			"bookmark.listAllForSearch": () => [bookmark(1).link],
		});
		expect((await readLibrary(client, "u_1")).links).toHaveLength(1);
		expect(calls.length).toBeLessThan(6);
	});
});
