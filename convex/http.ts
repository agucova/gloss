import { httpRouter } from "convex/server";

import type { Doc, Id } from "./_generated/dataModel";
import type { ActionCtx } from "./_generated/server";

import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { authComponent, createAuth } from "./auth";
import { clampLimit } from "./lib/limits";
import { rateLimiter } from "./lib/ratelimit";
import { savedTime } from "./lib/recency";
import { isDevDeployment, isTestEmail } from "./lib/testUsers";

const http = httpRouter();

// Register Better-Auth routes (handles /api/auth/*).
//
// `cors: true` makes the component derive the allowlist from the auth
// options' `trustedOrigins`, which convex/auth.ts resolves per request so the
// Firefox extension's per-installation origin can be admitted. Passing an
// explicit `allowedOrigins` here would add a second, static copy of that
// decision for the two to drift apart on.
authComponent.registerRoutes(http, createAuth, { cors: true });

// ─── Helpers ────────────────────────────────────────

function corsHeaders(): Record<string, string> {
	return {
		"Access-Control-Allow-Origin": "*",
		"Access-Control-Allow-Methods": "GET, POST, OPTIONS",
		"Access-Control-Allow-Headers": "Content-Type, Authorization",
	};
}

function json(data: unknown, status = 200): Response {
	return new Response(JSON.stringify(data), {
		status,
		headers: { "Content-Type": "application/json", ...corsHeaders() },
	});
}

async function validateApiKeyFromRequest(
	ctx: ActionCtx,
	request: Request
): Promise<{
	userId: Id<"users">;
	keyId: Id<"apiKeys">;
	scope: string;
} | null> {
	const authHeader = request.headers.get("Authorization");
	if (!authHeader?.startsWith("Bearer ")) return null;

	const token = authHeader.slice(7);
	const encoder = new TextEncoder();
	const data = encoder.encode(token);
	const hashBuffer = await crypto.subtle.digest("SHA-256", data);
	const hashArray = Array.from(new Uint8Array(hashBuffer));
	const keyHash = hashArray
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("");

	const result = await ctx.runQuery(internal.apiKeys.validate, { keyHash });
	return result ?? null;
}

// Fire-and-forget lastUsedAt bump. Logs failures but never throws — the
// request has already succeeded by the time we touch the key.
async function touchApiKey(
	ctx: ActionCtx,
	keyId: Id<"apiKeys">
): Promise<void> {
	try {
		await ctx.runMutation(internal.apiKeys.touch, { keyId });
	} catch (err) {
		console.error("[http] failed to touch api key", err);
	}
}

// ─── CLI OAuth (PKCE) endpoints ─────────────────────
// Browser-initiated PKCE flow that mints an API key without the CLI ever
// holding the user's session. See packages/cli/src/lib/oauth.ts for the
// client side.

http.route({
	path: "/api/auth/cli/authorize",
	method: "GET",
	handler: httpAction(async (ctx, request) => {
		// Each authorize call inserts a row into `cliAuthPending`, so without a
		// limit a script could fill the table. Test runs all share one address
		// and would exhaust it, so dev deployments skip the check.
		const { ip } = await ctx.meta.getRequestMetadata();
		const limit =
			process.env.ALLOW_DEV_MINT === "true"
				? { ok: true, retryAfter: 0 }
				: await rateLimiter.limit(ctx, "cliAuthorizePerIp", {
						key: ip ?? "unknown",
					});
		if (!limit.ok) {
			return json(
				{
					error: "rate_limited",
					retry_after_ms: limit.retryAfter,
				},
				429
			);
		}

		const url = new URL(request.url);
		const codeChallenge = url.searchParams.get("code_challenge");
		const redirectUri = url.searchParams.get("redirect_uri");
		const state = url.searchParams.get("state");

		if (!codeChallenge || !redirectUri || !state) {
			return json({ error: "Missing required parameters" }, 400);
		}

		let requestId: string;
		try {
			const result = await ctx.runMutation(
				internal.cliAuth.createPendingRequest,
				{ codeChallenge, redirectUri, state }
			);
			requestId = result.requestId;
		} catch (err) {
			return json(
				{ error: err instanceof Error ? err.message : "invalid_request" },
				400
			);
		}

		const siteUrl = process.env.SITE_URL;
		if (!siteUrl) {
			return json({ error: "Server misconfigured: SITE_URL unset" }, 500);
		}
		const consentUrl = new URL("/cli/authorize", siteUrl);
		consentUrl.searchParams.set("request", requestId);
		return new Response(null, {
			status: 302,
			headers: { Location: consentUrl.toString() },
		});
	}),
});

http.route({
	path: "/api/auth/cli/token",
	method: "POST",
	handler: httpAction(async (ctx, request) => {
		let body: { code?: string; code_verifier?: string; auth_id?: string };
		try {
			body = (await request.json()) as typeof body;
		} catch {
			return json({ error: "Invalid JSON body" }, 400);
		}

		const { code, code_verifier, auth_id } = body;
		if (!code || !code_verifier || !auth_id) {
			return json({ error: "Missing code, code_verifier, or auth_id" }, 400);
		}

		try {
			const result = await ctx.runMutation(internal.cliAuth.exchangeForApiKey, {
				requestId: auth_id as Id<"cliAuthPending">,
				authCode: code,
				codeVerifier: code_verifier,
			});
			return json({
				api_key: result.apiKey,
				key_id: result.keyId,
				scope: result.scope,
			});
		} catch (err) {
			const message = err instanceof Error ? err.message : "invalid_grant";
			return json({ error: message }, 400);
		}
	}),
});

http.route({
	path: "/api/auth/cli/token",
	method: "OPTIONS",
	handler: httpAction(async () => {
		return new Response(null, { status: 204, headers: corsHeaders() });
	}),
});

// ─── Dev-only: session-cookie helper for e2e ────────
// Mints a Better-Auth session for an existing seed user so Playwright tests
// can inject the cookie into a browser context. Uses the testUtils plugin
// which is registered in convex/auth.ts only when ALLOW_DEV_MINT=true. This
// endpoint MUST stay 404 when the plugin isn't registered (i.e. on prod).
http.route({
	path: "/api/auth/_dev/create-session",
	method: "POST",
	handler: httpAction(async (ctx, request) => {
		if (!isDevDeployment()) {
			return json({ error: "disabled" }, 404);
		}

		let body: { email?: string };
		try {
			body = (await request.json()) as typeof body;
		} catch {
			return json({ error: "Invalid JSON body" }, 400);
		}
		const email = body.email;
		if (!email) return json({ error: "email is required" }, 400);

		const { auth } = await authComponent.getAuth(createAuth, ctx);

		const authCtx = await (
			auth as unknown as {
				$context: Promise<{
					test?: {
						login: (opts: { userId: string }) => Promise<{
							cookies: Array<{
								name: string;
								value: string;
								domain: string;
								path: string;
								httpOnly?: boolean;
								secure?: boolean;
								sameSite?: "Lax" | "Strict" | "None";
							}>;
						}>;
					};
				}>;
			}
		).$context;
		if (!authCtx.test) {
			return json(
				{ error: "testUtils plugin is not registered — check ALLOW_DEV_MINT" },
				500
			);
		}

		// Look up the Better-Auth userId via our users table's authId column
		// (populated by the onCreate user trigger in convex/auth.ts). Every
		// seed user already has a Better-Auth user record because the seed
		// runs through the same component triggers.
		const appUser = await ctx.runQuery(internal.cliAuth._devLookupAuthId, {
			email,
		});
		if (!appUser?.authId) {
			return json({ error: `No Better-Auth user found for ${email}` }, 404);
		}

		const { cookies } = await authCtx.test.login({ userId: appUser.authId });
		return json({ cookies });
	}),
});

// Dev-only: flip a seed user's profileVisibility so e2e tests can exercise
// the access-control matrix. 404 when ALLOW_DEV_MINT isn't set.
http.route({
	path: "/api/_dev/set-visibility",
	method: "POST",
	handler: httpAction(async (ctx, request) => {
		if (!isDevDeployment()) {
			return json({ error: "disabled" }, 404);
		}
		let body: {
			email?: string;
			visibility?: "public" | "friends" | "private";
		};
		try {
			body = (await request.json()) as typeof body;
		} catch {
			return json({ error: "Invalid JSON body" }, 400);
		}
		const { email, visibility } = body;
		if (
			!email ||
			(visibility !== "public" &&
				visibility !== "friends" &&
				visibility !== "private")
		) {
			return json({ error: "email and visibility are required" }, 400);
		}
		try {
			await ctx.runMutation(internal.testing.setVisibility, {
				email,
				visibility,
			});
			return json({ success: true });
		} catch (err) {
			return json(
				{ error: err instanceof Error ? err.message : "mutation failed" },
				400
			);
		}
	}),
});

http.route({
	path: "/api/_dev/set-visibility",
	method: "OPTIONS",
	handler: httpAction(async () => {
		return new Response(null, { status: 204, headers: corsHeaders() });
	}),
});

/** A dev-only JSON endpoint. 404 unless ALLOW_DEV_MINT is set. */
function devRoute(
	path: string,
	handler: (ctx: ActionCtx, body: Record<string, unknown>) => Promise<unknown>
) {
	http.route({
		path,
		method: "POST",
		handler: httpAction(async (ctx, request) => {
			if (!isDevDeployment()) {
				return json({ error: "disabled" }, 404);
			}
			try {
				const body = (await request.json()) as Record<string, unknown>;
				return json(await handler(ctx, body));
			} catch (err) {
				return json(
					{ error: err instanceof Error ? err.message : "failed" },
					400
				);
			}
		}),
	});
}

function requireString(body: Record<string, unknown>, key: string): string {
	const value = body[key];
	if (typeof value !== "string" || !value) {
		throw new Error(`${key} is required`);
	}
	return value;
}

// Create a throwaway user through Better-Auth, so the same triggers run as for
// a real sign-up. Calling it again for the same email changes nothing.
devRoute("/api/_dev/create-user", async (ctx, body) => {
	const email = requireString(body, "email").toLowerCase();
	const name = requireString(body, "name");
	// Left out to get a user who still has to choose one.
	const username = body.username
		? requireString(body, "username").toLowerCase()
		: undefined;
	const image = body.image ? requireString(body, "image") : undefined;
	if (image && !/^https?:\/\//.test(image)) {
		throw new Error("image must be an http or https URL");
	}
	if (!isTestEmail(email)) {
		throw new Error("email must end in .test, e.g. ada@gloss.test");
	}
	const { auth } = await authComponent.getAuth(createAuth, ctx);
	const { internalAdapter } = await auth.$context;
	if (!(await internalAdapter.findUserByEmail(email))) {
		await internalAdapter.createUser(
			{ email, name, image, emailVerified: true },
			{ method: "admin" }
		);
	}
	const { userId } = await ctx.runMutation(internal.testing.setE2eUsername, {
		email,
		username,
		image,
	});
	return { userId, email, username };
});

devRoute("/api/_dev/delete-user", (ctx, body) =>
	ctx.runMutation(internal.testing.deleteE2eUser, {
		email: requireString(body, "email").toLowerCase(),
	})
);

devRoute("/api/_dev/end-sessions", async (ctx, body) => {
	await ctx.runMutation(internal.testing.endSessions, {
		email: requireString(body, "email").toLowerCase(),
	});
	return { success: true };
});

// Set up a test user's stand-in for Curius (convex/curiusFake.ts), and read
// back what Gloss asked of it. Fields left out keep their value.
devRoute("/api/_dev/curius", (ctx, body) =>
	ctx.runMutation(internal.curiusFake.configure, {
		...body,
		email: requireString(body, "email").toLowerCase(),
	})
);

// ─── CLI API endpoints ──────────────────────────────
// These provide REST-like access for the CLI and MCP server,
// authenticated via API key Bearer tokens.

const SEARCH_TYPES = new Set(["highlight", "bookmark", "comment"]);

const pageSize = (url: URL) =>
	clampLimit(Number(url.searchParams.get("limit") || 20), 20, 100);

function apiTag(tag: Doc<"tags">) {
	return {
		id: tag._id,
		name: tag.name,
		color: tag.color ?? null,
		isSystem: tag.isSystem,
	};
}

/** Convex rejects a cursor it didn't issue; that's the caller's mistake. */
async function withCursor<T>(read: () => Promise<T>): Promise<T | Response> {
	try {
		return await read();
	} catch (err) {
		console.warn("[http] rejected list request", err);
		return json({ error: "Invalid cursor" }, 400);
	}
}

http.route({
	path: "/api/search",
	method: "GET",
	handler: httpAction(async (ctx, request) => {
		const auth = await validateApiKeyFromRequest(ctx, request);
		if (!auth) return json({ error: "Authentication required" }, 401);

		const url = new URL(request.url);
		const param = (name: string) => url.searchParams.get(name) || undefined;
		const q = param("q");
		if (!q) return json({ error: "Query parameter 'q' is required" }, 400);

		for (const name of ["after", "before"]) {
			const value = param(name);
			if (value && Number.isNaN(new Date(value).getTime())) {
				return json({ error: `'${name}' is not a valid date` }, 400);
			}
		}
		const types = param("types")?.split(",");
		const unknownType = types?.find((t) => !SEARCH_TYPES.has(t));
		if (unknownType !== undefined) {
			return json({ error: `Unknown type '${unknownType}'` }, 400);
		}
		const sortBy = param("sortBy");
		if (sortBy && sortBy !== "relevance" && sortBy !== "created") {
			return json({ error: "'sortBy' must be relevance or created" }, 400);
		}

		const limit = pageSize(url);
		const offset = Math.max(0, Math.floor(Number(param("offset")) || 0));
		const results = await ctx.runQuery(internal.search.searchByUserInternal, {
			userId: auth.userId,
			q,
			limit,
			offset,
			types,
			tagId: param("tagId"),
			tagName: param("tagName"),
			domain: param("domain"),
			url: param("url"),
			after: param("after"),
			before: param("before"),
			sortBy,
		});
		await touchApiKey(ctx, auth.keyId);

		return json({
			results: results.results.map((r) => ({
				type: r.entityType,
				id: r.entityId,
				url: r.url,
				text: r.entityType === "highlight" ? r.content : undefined,
				title: r.entityType === "bookmark" ? r.content : r.title,
				content: r.entityType === "comment" ? r.content : undefined,
				highlightText: r.highlightText,
				user: r.user && {
					id: r.user._id,
					name: r.user.name,
					image: r.user.image ?? null,
				},
				tags: r.bookmark?.tags.map(apiTag),
				score: 1,
				ftsScore: 1,
				semanticScore: 0,
				createdAt: new Date(r.createdAt).toISOString(),
			})),
			meta: {
				query: q,
				mode: "fts",
				semanticSearchUsed: false,
				total: results.total,
				limit,
				offset,
				sortBy: sortBy ?? "relevance",
			},
		});
	}),
});

http.route({
	path: "/api/highlights/mine",
	method: "GET",
	handler: httpAction(async (ctx, request) => {
		const auth = await validateApiKeyFromRequest(ctx, request);
		if (!auth) return json({ error: "Authentication required" }, 401);

		const url = new URL(request.url);
		const cursor = url.searchParams.get("cursor") || null;
		const read = () =>
			ctx.runQuery(internal.highlights.listByUserInternal, {
				userId: auth.userId,
				paginationOpts: { numItems: pageSize(url), cursor },
			});
		const result = cursor ? await withCursor(read) : await read();
		if (result instanceof Response) return result;
		await touchApiKey(ctx, auth.keyId);

		return json({
			items: result.page.map((h) => ({
				id: h._id,
				url: h.url,
				text: h.text,
				title: h.title ?? null,
				visibility: h.visibility,
				createdAt: new Date(savedTime(h)).toISOString(),
				user: { id: h.userId, name: null, image: null },
			})),
			nextCursor: result.isDone ? null : result.continueCursor,
		});
	}),
});

http.route({
	path: "/api/bookmarks",
	method: "GET",
	handler: httpAction(async (ctx, request) => {
		const auth = await validateApiKeyFromRequest(ctx, request);
		if (!auth) return json({ error: "Authentication required" }, 401);

		const url = new URL(request.url);
		const cursor = url.searchParams.get("cursor") || null;
		const read = () =>
			ctx.runQuery(internal.bookmarks.listByUserInternal, {
				userId: auth.userId,
				paginationOpts: { numItems: pageSize(url), cursor },
			});
		const result = cursor ? await withCursor(read) : await read();
		if (result instanceof Response) return result;
		await touchApiKey(ctx, auth.keyId);

		return json({
			items: result.page.map((b) => ({
				id: b._id,
				url: b.url,
				title: b.title ?? null,
				description: b.description ?? null,
				favicon: b.favicon ?? null,
				visibility: b.visibility,
				tags: b.tags.map(apiTag),
				createdAt: new Date(savedTime(b)).toISOString(),
			})),
			nextCursor: result.isDone ? null : result.continueCursor,
		});
	}),
});

http.route({
	path: "/api/bookmarks/tags",
	method: "GET",
	handler: httpAction(async (ctx, request) => {
		const auth = await validateApiKeyFromRequest(ctx, request);
		if (!auth) return json({ error: "Authentication required" }, 401);

		const limit = new URL(request.url).searchParams.get("limit");
		const tags = await ctx.runQuery(internal.bookmarks.listTagsByUserInternal, {
			userId: auth.userId,
			limit: limit ? clampLimit(Number(limit), 50, 1000) : undefined,
		});
		await touchApiKey(ctx, auth.keyId);

		return json({
			tags: tags.map(apiTag),
		});
	}),
});

http.route({
	path: "/api/users/me",
	method: "GET",
	handler: httpAction(async (ctx, request) => {
		const auth = await validateApiKeyFromRequest(ctx, request);
		if (!auth) return json({ error: "Authentication required" }, 401);

		const user = await ctx.runQuery(internal.users.getByUserInternal, {
			userId: auth.userId,
		});
		if (!user) return json({ error: "User not found" }, 404);
		await touchApiKey(ctx, auth.keyId);

		return json({
			id: user._id,
			name: user.name,
			email: user.email,
			image: user.image ?? null,
		});
	}),
});

export default http;
