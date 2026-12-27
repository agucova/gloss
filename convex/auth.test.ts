import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { components } from "./_generated/api";
import {
	call,
	sessionOf,
	setupAuth,
	signIn,
	stubAuthEnv,
} from "./authkit.helpers";
import { type T } from "./testkit.helpers";

const email = "ada@example.com";

const ADMIN_ENDPOINTS = [
	["GET", "get-user"],
	["GET", "list-users"],
	["POST", "ban-user"],
	["POST", "create-user"],
	["POST", "has-permission"],
	["POST", "impersonate-user"],
	["POST", "list-user-sessions"],
	["POST", "remove-user"],
	["POST", "revoke-user-session"],
	["POST", "revoke-user-sessions"],
	["POST", "set-role"],
	["POST", "set-user-password"],
	["POST", "stop-impersonating"],
	["POST", "unban-user"],
	["POST", "update-user"],
] as const;

beforeEach(stubAuthEnv);
afterEach(() => {
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

const updateUser = (t: T, id: string, update: object) =>
	t.run((ctx) =>
		ctx.runMutation(components.betterAuth.adapter.updateOne, {
			input: { model: "user", where: [{ field: "_id", value: id }], update },
		})
	);

describe("signing in without development helpers", () => {
	it("has no admin endpoints, not even for someone with the role", async () => {
		const t = setupAuth();
		const first = await signIn(t, email);
		const { user } = await sessionOf(t, first ?? "");
		await updateUser(t, user.id, { role: "admin" });
		const cookie = (await signIn(t, email)) ?? "";
		expect((await sessionOf(t, cookie)).user.email).toBe(email);
		for (const [method, name] of ADMIN_ENDPOINTS) {
			for (const as of ["", cookie]) {
				const response = await call(t, method, `admin/${name}`, { cookie: as });
				expect([name, response.status]).toEqual([name, 404]);
			}
		}
	});

	it("has them in development, so the check above means something", async () => {
		vi.stubEnv("ALLOW_DEV_MINT", "true");
		const t = setupAuth();
		for (const [method, name] of ADMIN_ENDPOINTS) {
			const response = await call(t, method, `admin/${name}`);
			expect([name, response.status === 404]).toEqual([name, false]);
		}
	});

	it("keeps, lists and ends sessions", async () => {
		const t = setupAuth();
		const [first, second] = [await signIn(t, email), await signIn(t, email)];
		if (!first || !second) throw new Error("Not signed in");
		const listed = await call(t, "GET", "list-sessions", { cookie: first });
		expect(await listed.json()).toHaveLength(2);
		expect((await call(t, "POST", "sign-out", { cookie: first })).status).toBe(
			200
		);
		expect(await sessionOf(t, first)).toBeNull();
		expect(await sessionOf(t, second)).toMatchObject({ user: { email } });
	});

	it("keeps banned accounts out until the ban ends", async () => {
		const t = setupAuth();
		const { user } = await sessionOf(t, (await signIn(t, email)) ?? "");
		await updateUser(t, user.id, { banned: true });
		expect(await signIn(t, email)).toBeNull();
		await updateUser(t, user.id, { banExpires: Date.now() + 60_000 });
		expect(await signIn(t, email)).toBeNull();
		await updateUser(t, user.id, { banExpires: Date.now() - 1 });
		expect(await signIn(t, email)).not.toBeNull();
	});

	it("lets nobody give themselves a role or lift a ban", async () => {
		const t = setupAuth();
		const cookie = (await signIn(t, email)) ?? "";
		for (const body of [{ role: "admin" }, { banned: false }]) {
			await call(t, "POST", "update-user", {
				cookie,
				body: { ...body, name: "Ada L" },
			});
		}
		const { user } = await sessionOf(t, cookie);
		expect(user.role ?? "user").toBe("user");
	});
});
