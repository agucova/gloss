import type { BetterAuthPlugin } from "better-auth";

import { APIError } from "better-auth/api";

const field = <T extends "string" | "boolean" | "date">(type: T) => ({
	type,
	required: false,
	input: false,
});

interface BannedUser {
	id: string;
	banned?: boolean | null;
	banExpires?: Date | number | null;
}

/**
 * Keeps banned accounts from signing in.
 *
 * Better Auth's `admin` plugin does this too, but it also lets anyone with the
 * admin role impersonate and list users, so it is only loaded in development.
 * This adds no endpoints. It also describes the fields that plugin stores, so
 * that they are read, and the schema generated, the same way without it. No
 * request can set them.
 */
export const bans = (): BetterAuthPlugin => ({
	id: "bans",
	schema: {
		user: {
			fields: {
				role: field("string"),
				banned: field("boolean"),
				banReason: field("string"),
				banExpires: field("date"),
			},
		},
		session: { fields: { impersonatedBy: field("string") } },
	},
	init: (authContext) => ({
		options: {
			databaseHooks: {
				session: {
					create: {
						async before(session, ctx) {
							const { internalAdapter } = ctx?.context ?? authContext;
							const user = (await internalAdapter.findUserById(
								session.userId
							)) as BannedUser | null;
							if (!user?.banned) return;
							const { banExpires } = user;
							if (banExpires && new Date(banExpires).getTime() < Date.now()) {
								return;
							}
							throw new APIError("FORBIDDEN", {
								message: "This account can't be used.",
								code: "BANNED_USER",
							});
						},
					},
				},
			},
		},
	}),
});
