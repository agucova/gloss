import { HOUR, MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { ConvexError } from "convex/values";

import type { MutationCtx } from "../_generated/server";

import { components } from "../_generated/api";

const DAY = 24 * HOUR;

/**
 * App-level rate limits, all per-user unless otherwise noted.
 *
 * Numbers chosen to be generous for normal use but tight enough to stop
 * trivial abuse (e.g. a friend-request flood, a magic-link spam campaign
 * using someone else's inbox, a script DoS-ing the CLI authorize
 * endpoint). Token bucket lets short bursts through while still bounding
 * the long-run rate.
 */
export const rateLimiter = new RateLimiter(components.rateLimiter, {
	// Social actions
	friendRequestPerMinute: {
		kind: "token bucket",
		rate: 5,
		period: MINUTE,
		capacity: 5,
	},
	friendRequestPerDay: {
		kind: "fixed window",
		rate: 50,
		period: DAY,
	},
	commentCreate: {
		kind: "token bucket",
		rate: 10,
		period: MINUTE,
		capacity: 20,
	},
	highlightCreate: {
		kind: "token bucket",
		rate: 60,
		period: MINUTE,
		capacity: 120,
	},

	bookmarkCreate: {
		kind: "token bucket",
		rate: 60,
		period: MINUTE,
		capacity: 120,
	},

	// Identity / account actions — allow room for fat-fingers but not abuse.
	usernameChange: {
		kind: "fixed window",
		rate: 5,
		period: HOUR,
	},

	accountExport: {
		kind: "fixed window",
		rate: 10,
		period: HOUR,
	},

	// CLI authorize is keyed by IP (httpAction-level) — each request inserts
	// a row into cliAuthPending, so a script could otherwise fill the table.
	cliAuthorizePerIp: {
		kind: "fixed window",
		rate: 10,
		period: HOUR,
	},

	// Requests to Curius, a small service we are a guest on. The first limit is
	// for one user, the second for all of Gloss.
	curiusRequestPerUser: {
		kind: "token bucket",
		rate: 60,
		period: MINUTE,
		capacity: 20,
		maxReserved: 30,
	},
	curiusRequestGlobal: {
		kind: "token bucket",
		rate: 240,
		period: MINUTE,
		capacity: 20,
		maxReserved: 120,
	},
	curiusConnect: {
		kind: "token bucket",
		rate: 20,
		period: HOUR,
		capacity: 10,
	},
	curiusImportAgain: {
		kind: "fixed window",
		rate: 6,
		period: HOUR,
	},

	// Magic-link emails — keyed by the recipient address. Bounds the inbox
	// of any one user (against harassment + Resend billing) without making
	// legitimate "didn't arrive, resend" loops painful.
	magicLinkEmail: {
		kind: "fixed window",
		rate: 10,
		period: HOUR,
	},
});

type LimitName =
	typeof rateLimiter extends RateLimiter<infer Limits>
		? Extract<keyof Limits, string>
		: never;

/**
 * Count one use by this user, or refuse it.
 *
 * Not `throws: true`: that throws inside the component, and an error crossing
 * from there reaches clients without its data.
 */
export async function assertWithinLimit(
	ctx: MutationCtx,
	name: LimitName,
	key: string
): Promise<void> {
	const { ok, retryAfter } = await rateLimiter.limit(ctx, name, { key });
	if (!ok) throw new ConvexError({ kind: "RateLimited", name, retryAfter });
}
