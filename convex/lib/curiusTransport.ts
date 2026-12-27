import type { CuriusSession } from "@gloss/curius/session";

import { type CuriusApi, CuriusClient } from "@gloss/curius/client";

import type { Id } from "../_generated/dataModel";
import type { ActionCtx } from "../_generated/server";

import { internal } from "../_generated/api";
import { isUsableSession, openSession, sealSession } from "./curiusSession";
import { isTestEmail } from "./testUsers";

/**
 * The only way Gloss's server reaches Curius.
 *
 * Requests carry the user's own session, so what they may do is limited here
 * rather than trusted to callers: exact procedures, on one host. Users with a
 * `.test` address always get a stand-in (convex/curiusFake.ts), so no test can
 * touch the real site.
 */

const API = "https://curius.app/trpc/";
const TIMEOUT_MS = 20_000;
const USER_AGENT = "Gloss (+https://gloss.space)";

/**
 * Everything Gloss may ask of Curius. Nothing here changes an account, its
 * email, its password or who it follows, and nothing that does may be added.
 */
const PROCEDURES = new Map([
	["user.me", "GET"],
	["user.following", "GET"],
	["bookmark.listByHandle", "GET"],
	["bookmark.listAllForSearch", "GET"],
	["bookmark.getByUrl", "GET"],
	["highlight.followingRecent", "GET"],
	["bookmark.create", "POST"],
	["highlight.saveSnippet", "POST"],
	["highlight.delete", "POST"],
	["bookmark.delete", "POST"],
]);

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** Gloss's own limit was reached. Says nothing about Curius. */
export class CuriusBusyError extends Error {}

/** A `fetch` that refuses anything Gloss has no business asking of Curius. */
export function onlyPermitted(send: Fetch): Fetch {
	return async (url, init) => {
		const [target = ""] = url.split("?", 1);
		const procedure = target.startsWith(API) ? target.slice(API.length) : "";
		if (!init.method || PROCEDURES.get(procedure) !== init.method) {
			throw new Error("Gloss doesn't make this request to Curius");
		}
		// A redirect could take the session to an address nobody checked. The
		// 3xx answer itself reads as one we don't understand.
		return send(url, { ...init, redirect: "manual" });
	};
}

/** Names only: long enough for a field, and nothing like a value. */
const NAME = /^[a-z][a-z_]{0,39}$/i;

/** The fields a tRPC validation error is about, with what is wrong. */
function refusedFields(body: unknown): string[] {
	const { error } = (body ?? {}) as { error?: { message?: unknown } };
	let issues: unknown = null;
	try {
		issues = JSON.parse(String(error?.message));
	} catch {
		// Not a list of issues, and prose could hold anything.
	}
	if (!Array.isArray(issues)) return [];
	return issues.slice(0, 10).flatMap((issue) => {
		const { path, code } = (issue ?? {}) as Record<string, unknown>;
		if (!Array.isArray(path)) return [];
		const names = [...path, code].map((part) =>
			typeof part === "string" && NAME.test(part) ? part : "?"
		);
		return [names.join(".")];
	});
}

/**
 * Log what Curius objected to when it refuses a request as malformed, since
 * nothing else tells us what changed. Never values, nor whose request it was.
 */
export function logRefusals(send: Fetch): Fetch {
	return async (url, init) => {
		const response = await send(url, init);
		if (response.status === 400) {
			const body: unknown = await response
				.clone()
				.json()
				.catch(() => null);
			const [target = ""] = url.split("?", 1);
			const fields = refusedFields(body).join(", ") || "unknown fields";
			console.warn(
				`[curius] ${target.slice(API.length)} answered 400: ${fields}`
			);
		}
		return response;
	};
}

/** Send for real, once this user and Gloss as a whole are within limits. */
function sendToCurius(ctx: ActionCtx, userId: Id<"users">): Fetch {
	return async (url, init) => {
		const wait = await ctx.runMutation(internal.curiusSessions.takeTurn, {
			userId,
		});
		if (wait === null) throw new CuriusBusyError("Too many Curius requests");
		if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
		return fetch(url, {
			...init,
			headers: { ...init.headers, "User-Agent": USER_AGENT },
			// Started here, so waiting for a turn doesn't use up the timeout.
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
	};
}

/** Answer from the user's stand-in, which fails if none was set up. */
function sendToFake(ctx: ActionCtx, userId: Id<"users">): Fetch {
	return async (url, init) => {
		const answer = await ctx.runMutation(internal.curiusFake.respond, {
			userId,
			method: init.method ?? "GET",
			url,
			body: typeof init.body === "string" ? init.body : undefined,
		});
		return new Response(answer.body, { status: answer.status });
	};
}

interface Person {
	userId: Id<"users">;
	email: string;
}

function createClient(
	ctx: ActionCtx,
	{ userId, email }: Person,
	session: CuriusSession,
	onSession: (session: CuriusSession | null) => void
): CuriusApi {
	const isTest = isTestEmail(email);
	return new CuriusClient({
		session,
		onSession: (next) => {
			// Don't let something unusable replace a session that works.
			if (!next || isUsableSession(next)) onSession(next);
		},
		fetch: onlyPermitted(
			logRefusals(isTest ? sendToFake(ctx, userId) : sendToCurius(ctx, userId))
		),
		paceMs: isTest ? 0 : undefined,
	});
}

/**
 * Use a session that was just handed over and isn't stored yet. Resolves with
 * the session sealed, as it is afterwards.
 */
export async function withNewSession<T>(
	ctx: ActionCtx,
	person: Person,
	session: CuriusSession,
	run: (client: CuriusApi) => Promise<T>
) {
	let latest = session;
	const client = createClient(ctx, person, session, (next) => {
		latest = next ?? latest;
	});
	const value = await run(client);
	return { value, sealed: await sealSession(person.userId, latest) };
}

/**
 * Call Curius as a connected user. Returns null when there is no session to
 * use, and rejects with a `CuriusError` when a request fails.
 */
export async function withCurius<T>(
	ctx: ActionCtx,
	userId: Id<"users">,
	run: (client: CuriusApi, curiusUserId: string) => Promise<T>
): Promise<{ value: T } | null> {
	const stored = await ctx.runQuery(internal.curiusSessions.load, { userId });
	if (!stored) return null;

	const changes: (CuriusSession | null)[] = [];
	const client = createClient(
		ctx,
		{ userId, email: stored.email },
		await openSession(userId, stored.sealed),
		(next) => {
			changes.push(next);
		}
	);
	try {
		return { value: await run(client, stored.curiusUserId) };
	} finally {
		const latest = changes.at(-1);
		if (latest !== undefined) {
			// Null means Curius ended the session, so there is nothing to keep.
			await ctx.runMutation(internal.curiusSessions.replace, {
				sessionId: stored.sessionId,
				replaces: stored.sealed.iv,
				sealed: latest && (await sealSession(userId, latest)),
			});
		}
	}
}
