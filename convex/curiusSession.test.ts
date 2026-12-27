import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, internal } from "./_generated/api";
import { openSession, sealSession } from "./lib/curiusSession";
import { logRefusals, onlyPermitted } from "./lib/curiusTransport";
import {
	connectCurius,
	curiusSession,
	setup,
	signUp,
	signUpWithCurius,
	stubCuriusEnv,
	type T,
} from "./testkit.helpers";

/*
 * What we promise people about their Curius login: it is stored encrypted,
 * used only for a fixed list of calls, never shown to anyone, and deleted when
 * it should be.
 */

beforeEach(stubCuriusEnv);
afterEach(() => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const sessions = (t: T) =>
	t.run((ctx) => ctx.db.query("curiusSessions").collect());

describe("encryption", () => {
	it("seals a session for one user, and opens it for no other", async () => {
		const sealed = await sealSession("ada", curiusSession);
		expect(new TextDecoder().decode(sealed.ciphertext)).not.toContain("SECRET");
		expect(await openSession("ada", sealed)).toEqual(curiusSession);
		await expect(openSession("eve", sealed)).rejects.toThrow();
	});

	it("is what reaches the database, for pending and confirmed logins", async () => {
		const t = setup();
		const ada = await signUpWithCurius(t, "ada");
		const check = async () => {
			const [row] = await sessions(t);
			if (!row) throw new Error("No session stored");
			const bytes = new TextDecoder().decode(row.sealed.ciphertext);
			const { sealed: _, ...rest } = row;
			expect(bytes + JSON.stringify(rest)).not.toContain("SECRET");
			expect(await openSession(ada.id, row.sealed)).toEqual(curiusSession);
		};
		await ada.as.action(api.curius.beginConnect, { session: curiusSession });
		await check();
		await ada.as.mutation(api.curius.confirmConnect, { visibility: "friends" });
		await check();
	});

	it("moves to a new key, after which the old one can go", async () => {
		const t = setup();
		const ada = await signUpWithCurius(t, "ada");
		await connectCurius(ada);
		const next = `v2:${btoa("n".repeat(32))}`;
		vi.stubEnv(
			"CURIUS_SESSION_KEYS",
			`${process.env.CURIUS_SESSION_KEYS},${next}`
		);
		await t.action(internal.curiusSessions.resealAll, {});
		vi.stubEnv("CURIUS_SESSION_KEYS", next);
		const [row] = await sessions(t);
		expect(row?.sealed.keyVersion).toBe("v2");
		expect(row && (await openSession(ada.id, row.sealed))).toEqual(
			curiusSession
		);
	});

	it("refuses to connect without a key, before asking Curius", async () => {
		const t = setup();
		const ada = await signUpWithCurius(t, "ada");
		vi.stubEnv("CURIUS_SESSION_KEYS", "");
		await expect(
			ada.as.action(api.curius.beginConnect, { session: curiusSession })
		).rejects.toThrow(/not set/);
		expect((await ada.fake()).requests).toEqual([]);
		expect(await sessions(t)).toEqual([]);
	});
});

describe("what a session is used for", () => {
	it("is limited to the calls Gloss needs", async () => {
		const send = vi.fn(async () => new Response());
		const request = onlyPermitted(send);
		for (const [url, method] of [
			["https://curius.app/trpc/user.deleteAccount", "POST"],
			["https://curius.app/trpc/user.updateEmail", "POST"],
			["https://curius.app/trpc/user.follow", "POST"],
			["https://curius.app/trpc/bookmark.delete", "GET"],
			["https://curius.app/trpc/user.me", "POST"],
			["https://curius.app/trpc/bookmark.create", "GET"],
			// tRPC runs several procedures when they are joined by commas.
			["https://curius.app/trpc/user.me,user.deleteAccount", "GET"],
			["https://curius.app/trpc/../api/auth/sign-out", "GET"],
			["https://curius.app.evil.example/trpc/user.me", "GET"],
			["http://curius.app/trpc/user.me", "GET"],
		] as const) {
			await expect(request(url, { method })).rejects.toThrow(/doesn't make/);
		}
		expect(send).not.toHaveBeenCalled();
		await request("https://curius.app/trpc/user.me", { method: "GET" });
		expect(send).toHaveBeenCalledOnce();
	});

	it("logs what Curius objected to, by name and never by value", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const issues = [
			{ code: "too_big", path: ["limit"], message: "secret 1" },
			{ code: "secret-2!", path: ["input", 3, "secret 3"] },
		];
		const refuse = (body: string, status = 400) =>
			logRefusals(async () => new Response(body, { status }))(
				"https://curius.app/trpc/user.me?input=secret",
				{ method: "GET" }
			);
		const body = JSON.stringify({ error: { message: JSON.stringify(issues) } });
		const response = await refuse(body);
		// Still readable by whoever asked.
		expect(await response.text()).toBe(body);
		await refuse(JSON.stringify({ error: { message: "secret 4" } }));
		await refuse("secret 5");
		await refuse("fine", 200);
		expect(warn.mock.calls).toEqual([
			["[curius] user.me answered 400: limit.too_big, input.?.?.?"],
			["[curius] user.me answered 400: unknown fields"],
			["[curius] user.me answered 400: unknown fields"],
		]);
		warn.mockRestore();
	});

	it("only reads the account until the user confirms it", async () => {
		const t = setup();
		const ada = await signUpWithCurius(t, "ada", {
			library: [{ url: "https://example.com/a", highlights: ["words"] }],
		});
		await ada.as.action(api.curius.beginConnect, { session: curiusSession });
		expect(await ada.as.query(api.curius.getPending, {})).toMatchObject({
			handle: "ada",
			counts: { pages: 1, toRead: 0, highlights: null },
		});
		await t.mutation(internal.curiusWorker.sweep, {});
		await t.action(internal.curiusWorker.refreshFriends, { userId: ada.id });
		const { requests } = await ada.fake();
		expect(new Set(requests.map((r) => r.procedure))).toEqual(
			new Set(["user.me", "bookmark.listAllForSearch", "bookmark.listByHandle"])
		);
		expect(await t.run((ctx) => ctx.db.query("bookmarks").collect())).toEqual(
			[]
		);
	});

	it("never takes a test user to the real site", async () => {
		const fetch = vi.fn();
		vi.stubGlobal("fetch", fetch);
		const t = setup();
		const ada = await signUp(t, "ada", { email: "ada@gloss.test" });
		const begin = () =>
			ada.as.action(api.curius.beginConnect, { session: curiusSession });
		expect(await begin()).toEqual({ error: "unreachable" });
		vi.stubEnv("ALLOW_DEV_MINT", "false");
		expect(await begin()).toEqual({ error: "unreachable" });
		expect(fetch).not.toHaveBeenCalled();
	});

	it("never takes a real user to the stand-in", async () => {
		const t = setup();
		await signUp(t, "ada");
		await expect(
			t.mutation(internal.curiusFake.configure, {
				email: "ada@example.com",
				account: { id: "x", name: "x", handle: "x" },
			})
		).rejects.toThrow(/Only for .test/);
	});
});

describe("deletion", () => {
	it("follows cancelling, expiring, logging out and disconnecting", async () => {
		const t = setup();
		const ada = await signUpWithCurius(t, "ada");
		const begin = () =>
			ada.as.action(api.curius.beginConnect, { session: curiusSession });
		const syncState = async () => {
			const status = await ada.as.query(api.curius.getConnectionStatus, {});
			return status.connected && status.sync.state;
		};

		await begin();
		await ada.as.mutation(api.curius.cancelConnect, {});
		expect(await sessions(t)).toEqual([]);

		await begin();
		for (const { _id: sessionId } of await sessions(t)) {
			await t.mutation(internal.curiusSessions.expire, { sessionId });
		}
		expect(await sessions(t)).toEqual([]);

		await connectCurius(ada);
		await ada.fake({ failWith: 401 });
		await t.action(internal.curiusWorker.recheck, { userId: ada.id });
		await t.action(internal.curiusWorker.recheck, { userId: ada.id });
		expect(await syncState()).toBe("login");
		expect(await sessions(t)).toEqual([]);

		await ada.fake({ failWith: null });
		expect(await begin()).toEqual({ ok: true, reconnected: true });
		expect(await syncState()).toBe("ok");
		await ada.as.mutation(api.curius.disconnect, {});
		expect(await sessions(t)).toEqual([]);
	});

	it("leaves nothing to confirm once the time is up", async () => {
		const t = setup();
		const ada = await signUpWithCurius(t, "ada");
		await ada.as.action(api.curius.beginConnect, { session: curiusSession });
		await t.run(async (ctx) => {
			const row = await ctx.db.query("curiusSessions").first();
			if (!row?.pending) return;
			const pending = { ...row.pending, expiresAt: Date.now() - 1 };
			await ctx.db.patch(row._id, { pending });
		});
		expect(await ada.as.query(api.curius.getPending, {})).toBeNull();
		await expect(
			ada.as.mutation(api.curius.confirmConnect, { visibility: "friends" })
		).rejects.toThrow(/too long/);
	});
});

describe("talking to curius.app", () => {
	const reply = (data: unknown) => Response.json({ result: { data } });
	const working = async (url: string) => {
		if (url.includes("user.me")) {
			return reply({ id: "c1", name: "Ada", handle: "ada" });
		}
		return reply(url.includes("listByHandle") ? { bookmarks: [] } : []);
	};

	it("never puts the session in logs, errors or results", async () => {
		const printed: unknown[] = [];
		const describeError = (error: unknown): string =>
			error instanceof Error
				? `${error.stack} ${describeError(error.cause)}`
				: String(error);
		for (const level of ["log", "info", "warn", "error", "debug"] as const) {
			vi.spyOn(console, level).mockImplementation((...args) => {
				printed.push(...args.map(describeError));
			});
		}
		const fetch = vi.fn(working);
		vi.stubGlobal("fetch", fetch);
		const t = setup();
		const ada = await signUp(t, "ada");
		const seen: unknown[] = [];
		const attempt = async (run: () => Promise<unknown>) => {
			try {
				seen.push(await run());
			} catch (error) {
				seen.push(describeError(error));
			}
		};
		const begin = () =>
			ada.as.action(api.curius.beginConnect, { session: curiusSession });
		await attempt(begin);
		await ada.as.mutation(api.curius.confirmConnect, { visibility: "friends" });

		const echo = `your cookie is ${curiusSession.value}`;
		for (const respond of [
			async () => new Response(echo, { status: 401 }),
			async () => new Response(echo, { status: 403 }),
			async () => new Response(echo, { status: 404 }),
			async () => new Response(echo),
			async () => reply({ unexpected: echo }),
		]) {
			fetch.mockImplementation(respond);
			await attempt(begin);
			await attempt(() =>
				t.action(internal.curiusWorker.recheck, { userId: ada.id })
			);
			seen.push(await ada.as.query(api.curius.getConnectionStatus, {}));
		}
		fetch.mockRejectedValue(new DOMException(echo, "TimeoutError"));
		await attempt(begin);
		const { name, value } = curiusSession;
		for (const session of [
			{ name, value: `${value}\r\nX: y` },
			{ name, value, extra: value },
			{ name, value: [value] },
			{ name, value: { value } },
			{ name, value, expiresAt: value },
			{ name: 1, value },
			{ name: value, value },
			{ value },
			value,
			[value],
			null,
		]) {
			await attempt(() => ada.as.action(api.curius.beginConnect, { session }));
		}
		// Unusable input is an answer, not an error for something to log.
		expect(seen.slice(-11).every((s) => typeof s === "object")).toBe(true);
		seen.push(await ada.as.query(api.curius.getPending, {}));
		seen.push(await ada.as.action(api.users.exportData, {}));
		await ada.as.mutation(api.curius.disconnect, {});

		expect(fetch.mock.calls.length).toBeGreaterThan(8);
		expect(JSON.stringify([seen, printed])).not.toContain("SESSION-SECRET");
	}, 60_000);

	it("doesn't follow a redirect, which could lead anywhere", async () => {
		const fetch = vi.fn(async (_url: string, init: RequestInit) => {
			// As a browser or server would if it were allowed to.
			if (init.redirect !== "manual") throw new Error("Followed a redirect");
			return new Response(null, {
				status: 302,
				headers: { location: "https://evil.example/" },
			});
		});
		vi.stubGlobal("fetch", fetch);
		const t = setup();
		const ada = await signUp(t, "ada");
		expect(
			await ada.as.action(api.curius.beginConnect, { session: curiusSession })
		).toEqual({ error: "changed" });
		expect(fetch).toHaveBeenCalledOnce();
		// The transport insists, whatever the client asks for.
		const send = vi.fn(async (_url: string, _init: RequestInit) =>
			Response.json({})
		);
		await onlyPermitted(send)("https://curius.app/trpc/user.me", {
			method: "GET",
			redirect: "follow",
		});
		expect(send.mock.calls[0]?.[1].redirect).toBe("manual");
	});

	it("keeps the replacement when Curius renews the session", async () => {
		const value = "RENEWED-0123456789";
		vi.stubGlobal("fetch", async (url: string) => {
			const response = await working(url);
			response.headers.append(
				"set-cookie",
				`${curiusSession.name}=${value}; Path=/; Max-Age=1000; HttpOnly`
			);
			return response;
		});
		const t = setup();
		const ada = await signUp(t, "ada");
		await ada.as.action(api.curius.beginConnect, { session: curiusSession });
		const [row] = await sessions(t);
		expect(row && (await openSession(ada.id, row.sealed)).value).toBe(value);
	});

	it("says who is asking, and sends the session nowhere else", async () => {
		const fetch = vi.fn(working);
		vi.stubGlobal("fetch", fetch);
		const t = setup();
		const ada = await signUp(t, "ada");
		await ada.as.action(api.curius.beginConnect, { session: curiusSession });
		for (const [url, init] of fetch.mock.calls as unknown as [
			string,
			RequestInit,
		][]) {
			expect(url).toMatch(/^https:\/\/curius\.app\/trpc\//);
			expect(url).not.toContain("SECRET");
			expect(init.redirect).toBe("manual");
			const headers = new Headers(init.headers);
			expect(headers.get("user-agent")).toMatch(/^Gloss/);
			expect(headers.has("origin")).toBe(false);
		}
	});
});
