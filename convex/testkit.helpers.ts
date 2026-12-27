import type { FunctionArgs } from "convex/server";

/**
 * Shared setup for the convex-test suites. The Convex bundler skips files with
 * more than one dot in the name, so this never ships.
 */
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { convexTest } from "convex-test";
import { vi } from "vitest";

import type { Doc, Id } from "./_generated/dataModel";

import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "./**/*.js", "!./**/*.test.ts"]);

export function setup() {
	const t = convexTest(schema, modules);
	registerRateLimiter(t);
	return t;
}

export type T = ReturnType<typeof setup>;

/** Insert a user and return a client signed in as them. */
export async function signUp(
	t: T,
	username: string,
	overrides: Partial<Omit<Doc<"users">, "_id" | "_creationTime">> = {}
) {
	const authId = `auth_${username}`;
	const id = await t.run((ctx) =>
		ctx.db.insert("users", {
			authId,
			name: username,
			email: `${username}@example.com`,
			emailVerified: true,
			username,
			...overrides,
		})
	);
	return { id, as: t.withIdentity({ subject: authId }) };
}

export type User = Awaited<ReturnType<typeof signUp>>;

export function befriend(t: T, a: Id<"users">, b: Id<"users">) {
	return t.run((ctx) =>
		ctx.db.insert("friendships", {
			requesterId: a,
			addresseeId: b,
			status: "accepted",
		})
	);
}

export function highlight(
	user: User,
	text: string,
	visibility: Doc<"highlights">["visibility"],
	url = "https://example.com/a",
	extra: { toCurius?: boolean; title?: string } = {}
) {
	return user.as.mutation(api.highlights.create, {
		...extra,
		url,
		text,
		selector: {
			quote: { type: "TextQuoteSelector", exact: text, prefix: "", suffix: "" },
		},
		visibility,
	});
}

export const firstPage = { numItems: 50, cursor: null };

export const curiusSession = {
	name: "__Secure-better-auth.session_token",
	value: "SESSION-SECRET-0123456789.signature%3D",
};

/** Let the test deployment encrypt sessions and use the Curius stand-in. */
export function stubCuriusEnv() {
	vi.stubEnv("ALLOW_DEV_MINT", "true");
	vi.stubEnv("CURIUS_SESSION_KEYS", `v1:${btoa("k".repeat(32))}`);
}

type FakeSettings = Omit<
	FunctionArgs<typeof internal.curiusFake.configure>,
	"email"
>;

/** A user whose Curius is the stand-in, which `fake` sets up and reads. */
export async function signUpWithCurius(
	t: T,
	username: string,
	settings: FakeSettings = {}
) {
	const email = `${username}@gloss.test`;
	const user = await signUp(t, username, { email });
	const fake = (changes: FakeSettings = {}) =>
		t.mutation(internal.curiusFake.configure, { email, ...changes });
	await fake({
		account: { id: `curius_${username}`, name: username, handle: username },
		timings: { graceMs: 0, loginRecheckMs: 0 },
		...settings,
	});
	return { ...user, fake };
}

type CuriusUser = Awaited<ReturnType<typeof signUpWithCurius>>;

export async function connectCurius(
	{ as }: CuriusUser,
	answers: Partial<FunctionArgs<typeof api.curius.confirmConnect>> = {}
) {
	await as.action(api.curius.beginConnect, { session: curiusSession });
	await as.mutation(api.curius.confirmConnect, {
		visibility: "friends",
		...answers,
	});
	await vi.waitUntil(async () => {
		const status = await as.query(api.curius.getConnectionStatus, {});
		return status.connected && status.lastImportStatus !== "running";
	});
}
