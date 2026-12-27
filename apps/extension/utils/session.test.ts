import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";

import { type ExtensionTestEnv, installBrowserStub } from "../test/setup";

const SITE = "https://example.convex.site";
mock.module("./env", () => ({
	CONVEX_SITE_URL: SITE,
	CONVEX_URL: "https://example.convex.cloud",
	WEB_URL: "https://gloss.space",
}));

const { adoptSession, endSession, getConvexToken } = await import("./session");

const realFetch = globalThis.fetch;
let env: ExtensionTestEnv;
let requests: Array<{
	url: string;
	cookie: string | null;
	credentials?: string;
}>;

function jwt(expiresInMs: number, label = "x"): string {
	const part = (value: unknown) =>
		btoa(JSON.stringify(value)).replace(/=+$/, "");
	const exp = Math.floor((Date.now() + expiresInMs) / 1000);
	return `${part({ alg: "ES256" })}.${part({ exp, label })}.signature`;
}

function cookies(sessionToken: string): string {
	return JSON.stringify({
		"__Secure-better-auth.session_token": {
			value: sessionToken,
			expires: new Date(Date.now() + 60_000).toISOString(),
		},
	});
}

/** Answer token requests by the session they carry; null means "no cookie". */
function serve(
	answer: (cookie: string | null) => Response | Promise<Response>
) {
	globalThis.fetch = (async (input: string, init: RequestInit = {}) => {
		const cookie = new Headers(init.headers).get("better-auth-cookie");
		requests.push({ url: input, cookie, credentials: init.credentials });
		return await answer(cookie);
	}) as unknown as typeof fetch;
}

const unauthorized = () => new Response("{}", { status: 401 });
const HOUR = 60 * 60 * 1000;

beforeEach(() => {
	env = installBrowserStub();
	requests = [];
});
afterEach(() => {
	globalThis.fetch = realFetch;
});

describe("getConvexToken", () => {
	test("reuses a stored token after a worker restart", async () => {
		const token = jwt(HOUR);
		await env.session.set({ "gloss.convexJwt": token });
		serve(unauthorized);
		expect(await getConvexToken()).toEqual({ kind: "token", token });
		expect(requests).toHaveLength(0);
	});

	test("renews a token that is about to expire, with the stored session", async () => {
		const fresh = jwt(HOUR, "fresh");
		await env.session.set({ "gloss.convexJwt": jwt(30_000) });
		await env.local.set({ "gloss.session": cookies("mine") });
		serve(() => Response.json({ token: fresh }));
		expect(await getConvexToken()).toEqual({ kind: "token", token: fresh });
		expect(requests[0]?.cookie).toContain("session_token=mine");
		expect(requests[0]?.credentials).toBe("omit");
	});

	test("forceRefresh skips a valid cached token", async () => {
		await env.session.set({ "gloss.convexJwt": jwt(HOUR) });
		serve(() => Response.json({ token: jwt(HOUR, "new") }));
		await getConvexToken(true);
		expect(requests).toHaveLength(1);
	});

	test("concurrent callers share one request", async () => {
		serve(() => Response.json({ token: jwt(HOUR) }));
		await Promise.all([getConvexToken(), getConvexToken(), getConvexToken()]);
		expect(requests).toHaveLength(1);
	});

	test("a network failure or server error keeps the session", async () => {
		await env.local.set({ "gloss.session": cookies("mine") });
		serve(() => Promise.reject(new TypeError("Failed to fetch")));
		expect(await getConvexToken()).toEqual({ kind: "unreachable" });
		serve(() => new Response("", { status: 503 }));
		expect(await getConvexToken()).toEqual({ kind: "unreachable" });
		expect(await env.local.get("gloss.session")).not.toEqual({});
	});

	test("an ended session falls back to the browser's cookie", async () => {
		await env.local.set({ "gloss.session": cookies("ended") });
		serve((cookie) =>
			cookie ? unauthorized() : Response.json({ token: jwt(HOUR) })
		);
		expect((await getConvexToken()).kind).toBe("token");
		expect(requests[1]?.credentials).toBe("include");
	});

	test("with no session anywhere, reports signed out and forgets", async () => {
		await env.local.set({ "gloss.session": cookies("ended") });
		serve(unauthorized);
		expect(await getConvexToken()).toEqual({ kind: "signed-out" });
		expect(await env.local.get("gloss.session")).toEqual({});
	});

	test("does not undo a sign-in that lands during a request", async () => {
		await env.local.set({ "gloss.session": cookies("old") });
		const token = jwt(HOUR, "new");
		serve(async (cookie) => {
			if (cookie?.includes("session_token=new"))
				return Response.json({ token });
			await env.local.set({ "gloss.session": cookies("new") });
			return unauthorized();
		});
		expect(await getConvexToken()).toEqual({ kind: "token", token });
		expect((await env.local.get("gloss.session"))["gloss.session"]).toContain(
			"new"
		);
	});
});

describe("adoptSession", () => {
	test("stores a session the server accepts", async () => {
		const session = cookies("web");
		serve(() => Response.json({ token: jwt(HOUR) }));
		expect(await adoptSession(session)).toBe(true);
		expect((await env.local.get("gloss.session"))["gloss.session"]).toBe(
			session
		);
	});

	test("a rejected session does not replace a working one", async () => {
		await env.local.set({ "gloss.session": cookies("mine") });
		serve(unauthorized);
		expect(await adoptSession(cookies("stale"))).toBe(false);
		expect((await env.local.get("gloss.session"))["gloss.session"]).toContain(
			"mine"
		);
	});

	test("the same session again costs no request", async () => {
		await env.local.set({ "gloss.session": cookies("mine") });
		serve(unauthorized);
		expect(await adoptSession(cookies("mine"))).toBe(false);
		expect(requests).toHaveLength(0);
	});
});

describe("endSession", () => {
	test("forgets the session even when the server can't be reached", async () => {
		await env.local.set({ "gloss.session": cookies("mine") });
		await env.session.set({ "gloss.convexJwt": jwt(HOUR) });
		serve(() => Promise.reject(new TypeError("Failed to fetch")));
		await endSession();
		expect(await env.local.get("gloss.session")).toEqual({});
		expect(await env.session.get("gloss.convexJwt")).toEqual({});
	});
});
