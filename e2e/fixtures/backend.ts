/**
 * Test users and direct backend access.
 *
 * Every test creates its own users, so suites can run in parallel and
 * repeatedly without reseeding. Requires `ALLOW_DEV_MINT=true` on the target
 * Convex deployment; the endpoints are 404 without it, as they are in
 * production.
 */

import { ConvexHttpClient } from "convex/browser";
import { randomUUID } from "node:crypto";

export const CONVEX_URL =
	process.env.VITE_CONVEX_URL || "https://glorious-toad-644.convex.cloud";
export const CONVEX_SITE_URL =
	process.env.VITE_CONVEX_SITE_URL ||
	CONVEX_URL.replace(/\.convex\.cloud$/, ".convex.site");
export const WEB_URL = "http://localhost:3001";

export interface SessionCookie {
	name: string;
	value: string;
	domain: string;
	path: string;
	httpOnly?: boolean;
	secure?: boolean;
	sameSite?: "Lax" | "Strict" | "None";
	expires?: number;
}

export interface TestUser {
	name: string;
	username: string;
	email: string;
	cookies: SessionCookie[];
	/** Calls Convex functions as this user. */
	client: ConvexHttpClient;
}

async function devPost(path: string, body: unknown): Promise<Response> {
	const request = () =>
		fetch(`${CONVEX_SITE_URL}${path}`, {
			method: "POST",
			headers: { "Content-Type": "application/json", Origin: WEB_URL },
			body: JSON.stringify(body),
		});
	// These calls are safe to repeat, so ride out a dropped connection.
	const response = await request().catch(request);
	if (!response.ok) {
		throw new Error(
			`${path} failed: ${response.status} ${await response.text()}\n` +
				"Is ALLOW_DEV_MINT=true set on the Convex deployment?"
		);
	}
	return response;
}

export async function createUser(
	displayName: string,
	/** False for someone who still has to choose a username. */
	hasUsername = true
): Promise<TestUser> {
	const suffix = randomUUID().replaceAll("-", "").slice(0, 10);
	const username = `e2e_${suffix}`;
	const name = `${displayName} ${suffix}`;
	const email = `${username}@gloss.test`;
	await devPost("/api/_dev/create-user", {
		email,
		name,
		...(hasUsername && { username }),
	});

	const session = await devPost("/api/auth/_dev/create-session", { email });
	const { cookies } = (await session.json()) as { cookies: SessionCookie[] };

	const tokenResponse = await fetch(
		`${CONVEX_SITE_URL}/api/auth/convex/token`,
		{
			headers: {
				Origin: WEB_URL,
				"Better-Auth-Cookie": cookies
					.map((cookie) => `${cookie.name}=${cookie.value}`)
					.join("; "),
			},
		}
	);
	const { token } = (await tokenResponse.json()) as { token?: string };
	if (!token) {
		throw new Error(`No Convex token for ${email}: ${tokenResponse.status}`);
	}
	const client = new ConvexHttpClient(CONVEX_URL);
	client.setAuth(token);

	return { name, username, email, cookies, client };
}

export async function deleteUser(user: TestUser): Promise<void> {
	await devPost("/api/_dev/delete-user", { email: user.email });
}

/** End every session the user has, as if from another device. */
export async function endSessions(user: TestUser): Promise<void> {
	await devPost("/api/_dev/end-sessions", { email: user.email });
}

/** The `better-auth_cookie` value the web client keeps in localStorage. */
export function authStorageValue(user: TestUser): string {
	return JSON.stringify(
		Object.fromEntries(
			user.cookies.map((cookie) => [
				cookie.name,
				{
					value: cookie.value,
					expires: cookie.expires
						? new Date(cookie.expires * 1000).toISOString()
						: null,
				},
			])
		)
	);
}
