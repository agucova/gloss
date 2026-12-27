/** Real sign-ins for the convex-test suites, by a link sent by email. */
import { expect, vi } from "vitest";

import betterAuthSchema from "./betterAuth/schema";
import { setup, type T } from "./testkit.helpers";

const SITE = "http://localhost:3001";
const authModules = import.meta.glob("./betterAuth/**/*.ts");

/** Text of the last email Gloss sent. */
let lastEmail = "";

/** For `beforeEach`: production's settings, and email that goes nowhere. */
export function stubAuthEnv() {
	lastEmail = "";
	vi.stubEnv("SITE_URL", SITE);
	vi.stubEnv("CONVEX_SITE_URL", "https://backend.example");
	vi.stubEnv("BETTER_AUTH_SECRET", "x".repeat(40));
	vi.stubEnv("RESEND_API_KEY", "re_test");
	vi.stubEnv("ALLOW_DEV_MINT", "");
	vi.spyOn(globalThis, "fetch").mockImplementation((_url, init) => {
		lastEmail = JSON.parse(String(init?.body)).text;
		return Promise.resolve(Response.json({ id: "sent" }));
	});
}

export function setupAuth() {
	const t = setup();
	t.registerComponent("betterAuth", betterAuthSchema, authModules);
	return t;
}

export const call = (
	t: T,
	method: string,
	path: string,
	{ cookie = "", body }: { cookie?: string; body?: object } = {}
) =>
	t.fetch(`/api/auth/${path}`, {
		method,
		headers: {
			origin: SITE,
			"content-type": "application/json",
			"better-auth-cookie": cookie,
		},
		body: method === "POST" ? JSON.stringify(body ?? {}) : undefined,
	});

/** Sign in as anyone does: ask for a link by email, then open it. */
export async function signIn(t: T, email: string): Promise<string | null> {
	const asked = await call(t, "POST", "sign-in/magic-link", {
		body: { email, name: "Ada", callbackURL: `${SITE}/` },
	});
	expect(asked.status).toBe(200);
	const link = new URL(/https?:\S+/.exec(lastEmail)?.[0] ?? "");
	const opened = await t.fetch(link.pathname + link.search, {
		redirect: "manual",
	});
	const cookies = opened.headers.get("set-cookie") ?? "";
	const token = /[\w.-]*better-auth\.session_token=[^;]+/.exec(cookies);
	return token?.[0] ?? null;
}

export async function sessionOf(t: T, cookie: string) {
	const response = await call(t, "GET", "get-session", { cookie });
	expect(response.status).toBe(200);
	return response.json();
}
