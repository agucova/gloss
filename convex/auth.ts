import { passkey as passkeyPlugin } from "@better-auth/passkey";
import {
	type AuthFunctions,
	createClient,
	type GenericCtx,
} from "@convex-dev/better-auth";
import { convex, crossDomain } from "@convex-dev/better-auth/plugins";
import { APIError } from "better-auth/api";
import { betterAuth, type BetterAuthOptions } from "better-auth/minimal";
import { admin, magicLink, testUtils } from "better-auth/plugins";
import { Resend } from "resend";

import type { DataModel } from "./_generated/dataModel";

import { components, internal } from "./_generated/api";
import { query } from "./_generated/server";
import authConfig from "./auth.config";
import betterAuthSchema from "./betterAuth/schema";
import { closeAccount } from "./lib/account";
import { rateLimiter } from "./lib/ratelimit";

/**
 * Better-Auth's CORS origin and the base for every redirect it issues.
 *
 * Read without asserting: `convex deploy` analyzes these modules in an
 * environment with no deployment env vars, and `createAuthOptions` runs at
 * module scope inside the Better-Auth component's adapter, so anything that
 * throws here fails the push itself even when the variable is set on the
 * target deployment.
 */
const siteUrl = process.env.SITE_URL ?? "";

// Chrome and Edge extension origins are stable — derived from the manifest
// `key` in development and from the store-assigned id in production — so they
// are enumerated explicitly. Set via
// `bunx convex env set EXTENSION_ORIGINS chrome-extension://<id>,...`.
const staticExtensionOrigins = (process.env.EXTENSION_ORIGINS ?? "")
	.split(",")
	.map((o) => o.trim())
	.filter(Boolean);

// Firefox derives a fresh random UUID for `moz-extension://` on every
// installation, so no fixed list can cover Firefox users. A wildcard is not an
// option either: the component strips one trailing `*` before handing the
// value to the CORS router, which then compares origins for exact equality.
// Echoing the request's own origin back is what remains.
//
// Restricting the echo to a full UUID under the moz-extension scheme keeps the
// blast radius at zero for the web: a page cannot forge an Origin header, and
// CORS is only ever enforced by a browser, so a non-browser client with a
// spoofed header was never subject to it and gains nothing. A Firefox
// extension that could reach this already holds host permissions granted at
// install and can read the cookie directly.
const MOZ_EXTENSION_ORIGIN =
	/^moz-extension:\/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Origins allowed to carry credentials to `/api/auth/*`. The component
 * resolves this per request and reuses the result as the CORS allowlist, so
 * this is the single place origins are decided.
 *
 * `request` is genuinely optional — Better-Auth also calls this with no
 * argument while building its context.
 */
const resolveTrustedOrigins = (request?: Request): string[] => {
	// A deployment serving real traffic without SITE_URL cannot complete a
	// single sign-in, and an empty allowlist entry would silently match
	// nothing. Assert on the request path only — Better-Auth also resolves
	// this with no request while building its context, and the push-time
	// analysis above must not throw.
	if (request && !siteUrl) {
		throw new Error(
			"SITE_URL is not set on this Convex deployment. " +
				"Set it with `bunx convex env set SITE_URL <web app origin>`."
		);
	}

	const origins = [
		siteUrl,
		"https://appleid.apple.com",
		...staticExtensionOrigins,
	].filter(Boolean);

	const origin = request?.headers.get("origin");
	if (origin && MOZ_EXTENSION_ORIGIN.test(origin)) {
		origins.push(origin);
	}
	return origins;
};

// AuthFunctions typing depends on the regenerated _generated/api.d.ts, which
// only stabilizes after convex dev reprocesses this file; a narrow cast keeps
// the initial build clean.
// oxlint-disable-next-line typescript-eslint/no-explicit-any
const authFunctions: AuthFunctions = internal.auth as any;

export const authComponent = createClient<DataModel, typeof betterAuthSchema>(
	components.betterAuth,
	{
		authFunctions,
		local: {
			schema: betterAuthSchema,
		},
		triggers: {
			user: {
				onCreate: async (ctx, authUser) => {
					const userId = await ctx.db.insert("users", {
						authId: authUser._id,
						name: authUser.name,
						email: authUser.email,
						emailVerified: authUser.emailVerified,
						image: authUser.image ?? undefined,
						profileVisibility: "public",
						highlightsVisibility: "friends",
						bookmarksVisibility: "public",
						highlightDisplayFilter: "friends",
						commentDisplayMode: "collapsed",
						themePreference: "system",
					});
					await ctx.db.insert("userStats", {
						userId,
						private: 0,
						friends: 0,
						public: 0,
						bookmarks: 0,
					});
					await authComponent.setUserId(ctx, authUser._id, userId);
				},
				onUpdate: async (ctx, newAuthUser, oldAuthUser) => {
					const changed: Record<string, unknown> = {};
					if (newAuthUser.name !== oldAuthUser.name) {
						changed.name = newAuthUser.name;
					}
					if (newAuthUser.email !== oldAuthUser.email) {
						changed.email = newAuthUser.email;
					}
					if (newAuthUser.emailVerified !== oldAuthUser.emailVerified) {
						changed.emailVerified = newAuthUser.emailVerified;
					}
					if (newAuthUser.image !== oldAuthUser.image) {
						changed.image = newAuthUser.image ?? undefined;
					}
					if (Object.keys(changed).length === 0) return;

					const user = await ctx.db
						.query("users")
						.withIndex("by_authId", (q) => q.eq("authId", newAuthUser._id))
						.first();
					if (!user) return;
					await ctx.db.patch(user._id, { ...changed, updatedAt: Date.now() });
				},
				onDelete: async (ctx, authUser) => {
					const user = await ctx.db
						.query("users")
						.withIndex("by_authId", (q) => q.eq("authId", authUser._id))
						.first();
					if (user) {
						await closeAccount(ctx, user);
					}
				},
			},
		},
	}
);

// Re-export the runtime-side internals the component calls back into.
// `authFunctions: internal.auth` resolves to these.
export const { onCreate, onUpdate, onDelete } = authComponent.triggersApi();

/**
 * Which sign-in methods the deployment is actually provisioned for. A
 * provider Better-Auth never registered answers `/sign-in/social` with
 * `404 PROVIDER_NOT_FOUND`, so any client that renders its button
 * unconditionally offers the user a dead end. These predicates are the
 * single source of truth: `createAuthOptions` builds the real providers
 * from them, and `getAuthCapabilities` reports them to clients so the UI
 * only ever offers what the backend can serve.
 */
const isGoogleConfigured = () =>
	Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
const isAppleConfigured = () =>
	Boolean(process.env.APPLE_CLIENT_ID && process.env.APPLE_CLIENT_SECRET);
const isMagicLinkConfigured = () => Boolean(process.env.RESEND_API_KEY);

export const createAuthOptions = (
	ctx: GenericCtx<DataModel>
): BetterAuthOptions => {
	const socialProviders: Record<string, object> = {};

	if (isGoogleConfigured()) {
		socialProviders.google = {
			clientId: process.env.GOOGLE_CLIENT_ID,
			clientSecret: process.env.GOOGLE_CLIENT_SECRET,
			prompt: "select_account",
		};
	}

	if (isAppleConfigured()) {
		socialProviders.apple = {
			clientId: process.env.APPLE_CLIENT_ID,
			clientSecret: process.env.APPLE_CLIENT_SECRET,
		};
	}

	const plugins: NonNullable<BetterAuthOptions["plugins"]> = [
		crossDomain({ siteUrl }),
		convex({ authConfig }),
		// Passkeys are bound to the site that creates them. Left to itself the
		// plugin would use this backend's own hostname, which browsers on the
		// web app refuse.
		passkeyPlugin({
			rpID: siteUrl ? new URL(siteUrl).hostname : undefined,
			rpName: "Gloss",
			origin: siteUrl || undefined,
		}),
		admin(),
	];

	if (isMagicLinkConfigured()) {
		plugins.push(
			magicLink({
				sendMagicLink: async ({ email, url }) => {
					// Rate-limit per recipient before we touch Resend. The ctx is
					// typed as possibly a query's, but this only runs from the
					// sign-in httpAction, which can write.
					const limit = await rateLimiter.limit(
						ctx as Parameters<typeof rateLimiter.limit>[0],
						"magicLinkEmail",
						{ key: email.toLowerCase() }
					);
					if (!limit.ok) {
						throw new APIError("TOO_MANY_REQUESTS", {
							message: "Too many sign-in emails. Try again in an hour.",
						});
					}

					const fromAddress =
						process.env.EMAIL_FROM ?? "Gloss <noreply@gloss.space>";
					const isProduction = process.env.NODE_ENV === "production";

					// Resend reports most failures as a returned `error`, not a throw.
					const { error } = await new Resend(process.env.RESEND_API_KEY).emails
						.send({
							from: fromAddress,
							to: email,
							subject: "Sign in to Gloss",
							html: `
									<div style="font-family: system-ui, -apple-system, sans-serif; max-width: 480px; margin: 0 auto; padding: 40px 20px;">
										<h1 style="font-size: 24px; font-weight: 500; margin-bottom: 24px; color: #1a1a1a;">Sign in to Gloss</h1>
										<p style="font-size: 16px; line-height: 1.5; color: #4a4a4a; margin-bottom: 24px;">
											Click the button below to sign in. This link expires in 10 minutes.
										</p>
										<a href="${url}" style="display: inline-block; background: #1a1a1a; color: #ffffff; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-size: 14px; font-weight: 500;">
											Sign in to Gloss
										</a>
										<p style="font-size: 14px; line-height: 1.5; color: #8a8a8a; margin-top: 32px;">
											If you didn't request this email, you can safely ignore it.
										</p>
									</div>
								`,
							headers: isProduction
								? undefined
								: { "X-Entity-Ref-ID": crypto.randomUUID() },
						})
						.catch((err: unknown) => ({ error: err }));
					if (error) {
						console.error("[auth] Failed to send magic link:", error);
						throw new APIError("BAD_GATEWAY", {
							message: "We couldn't send that email. Try again shortly.",
						});
					}
				},
			})
		);
	}

	// Email/password is intentionally OFF — the sign-in surface is social
	// (Google/Apple), magic link, and passkey only. This closes the
	// pre-hijack vector where an attacker registers victim@x.com via
	// unverified email+password and the victim's future Google sign-in
	// auto-links into the attacker's account.
	//
	// For e2e we use Better-Auth's test-utils plugin (registered only when
	// ALLOW_DEV_MINT=true), which mints sessions for existing users via
	// `test.login({ userId })` — no password required. The plugin is wired
	// up in `/api/auth/_dev/create-session` in convex/http.ts. ALLOW_DEV_MINT
	// must NEVER be set on the prod deployment.
	const allowDevMint = process.env.ALLOW_DEV_MINT === "true";
	if (allowDevMint) plugins.push(testUtils());

	return {
		baseURL: process.env.CONVEX_SITE_URL,
		trustedOrigins: resolveTrustedOrigins,
		database: authComponent.adapter(ctx),
		// Cookies are issued on the Convex site origin and consumed by the
		// web app (different origin) + the browser extension (different
		// origin). SameSite=None is required for cross-origin cookies to be
		// sent at all — Lax would strand any flow that falls back to real
		// cookies (e.g. the extension service worker, which can't reach the
		// crossDomain plugin's localStorage shim). Secure is required by
		// browsers whenever SameSite=None is set. Better-Auth auto-disables
		// Secure on localhost so dev still works.
		advanced: {
			defaultCookieAttributes: {
				sameSite: "none",
				secure: true,
			},
		},
		socialProviders:
			Object.keys(socialProviders).length > 0 ? socialProviders : undefined,
		account: {
			accountLinking: {
				enabled: true,
				trustedProviders: ["google", "apple"],
			},
		},
		plugins,
	};
};

export const createAuth = (ctx: GenericCtx<DataModel>) =>
	betterAuth(createAuthOptions(ctx));

export const getCurrentUser = query({
	args: {},
	handler: async (ctx) => {
		return authComponent.getAuthUser(ctx);
	},
});

/**
 * Sign-in methods this deployment can actually serve. Public on purpose —
 * it is read by the unauthenticated /login route, and it discloses only
 * which auth buttons to draw, never any credential.
 *
 * Passkey is always available: the plugin is registered unconditionally
 * and needs no deployment-level secret, only a credential the user has
 * already registered on their device.
 */
export const getAuthCapabilities = query({
	args: {},
	handler: () => ({
		google: isGoogleConfigured(),
		apple: isAppleConfigured(),
		magicLink: isMagicLinkConfigured(),
		passkey: true,
	}),
});
