/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as account from "../account.js";
import type * as apiKeys from "../apiKeys.js";
import type * as auth from "../auth.js";
import type * as bookmarks from "../bookmarks.js";
import type * as cliAuth from "../cliAuth.js";
import type * as comments from "../comments.js";
import type * as crons from "../crons.js";
import type * as curius from "../curius.js";
import type * as curiusFake from "../curiusFake.js";
import type * as curiusImport from "../curiusImport.js";
import type * as curiusOutbox from "../curiusOutbox.js";
import type * as curiusSessions from "../curiusSessions.js";
import type * as curiusWorker from "../curiusWorker.js";
import type * as feed from "../feed.js";
import type * as friendships from "../friendships.js";
import type * as highlights from "../highlights.js";
import type * as http from "../http.js";
import type * as lib_account from "../lib/account.js";
import type * as lib_audience from "../lib/audience.js";
import type * as lib_audienceChange from "../lib/audienceChange.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_banned from "../lib/banned.js";
import type * as lib_bans from "../lib/bans.js";
import type * as lib_bookmarks from "../lib/bookmarks.js";
import type * as lib_cascade from "../lib/cascade.js";
import type * as lib_comments from "../lib/comments.js";
import type * as lib_curiusCopy from "../lib/curiusCopy.js";
import type * as lib_curiusExtras from "../lib/curiusExtras.js";
import type * as lib_curiusPages from "../lib/curiusPages.js";
import type * as lib_curiusSession from "../lib/curiusSession.js";
import type * as lib_curiusSync from "../lib/curiusSync.js";
import type * as lib_curiusTransport from "../lib/curiusTransport.js";
import type * as lib_friendItems from "../lib/friendItems.js";
import type * as lib_friendMarks from "../lib/friendMarks.js";
import type * as lib_friends from "../lib/friends.js";
import type * as lib_highlightLookup from "../lib/highlightLookup.js";
import type * as lib_holds from "../lib/holds.js";
import type * as lib_imports from "../lib/imports.js";
import type * as lib_limits from "../lib/limits.js";
import type * as lib_ratelimit from "../lib/ratelimit.js";
import type * as lib_recency from "../lib/recency.js";
import type * as lib_retries from "../lib/retries.js";
import type * as lib_signInEmail from "../lib/signInEmail.js";
import type * as lib_stats from "../lib/stats.js";
import type * as lib_tagEdits from "../lib/tagEdits.js";
import type * as lib_tags from "../lib/tags.js";
import type * as lib_testUsers from "../lib/testUsers.js";
import type * as lib_unread from "../lib/unread.js";
import type * as lib_url from "../lib/url.js";
import type * as lib_username from "../lib/username.js";
import type * as lib_validators from "../lib/validators.js";
import type * as lib_visibility from "../lib/visibility.js";
import type * as library from "../library.js";
import type * as migrations from "../migrations.js";
import type * as moderation from "../moderation.js";
import type * as search from "../search.js";
import type * as seed from "../seed.js";
import type * as tags from "../tags.js";
import type * as testing from "../testing.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  account: typeof account;
  apiKeys: typeof apiKeys;
  auth: typeof auth;
  bookmarks: typeof bookmarks;
  cliAuth: typeof cliAuth;
  comments: typeof comments;
  crons: typeof crons;
  curius: typeof curius;
  curiusFake: typeof curiusFake;
  curiusImport: typeof curiusImport;
  curiusOutbox: typeof curiusOutbox;
  curiusSessions: typeof curiusSessions;
  curiusWorker: typeof curiusWorker;
  feed: typeof feed;
  friendships: typeof friendships;
  highlights: typeof highlights;
  http: typeof http;
  "lib/account": typeof lib_account;
  "lib/audience": typeof lib_audience;
  "lib/audienceChange": typeof lib_audienceChange;
  "lib/auth": typeof lib_auth;
  "lib/banned": typeof lib_banned;
  "lib/bans": typeof lib_bans;
  "lib/bookmarks": typeof lib_bookmarks;
  "lib/cascade": typeof lib_cascade;
  "lib/comments": typeof lib_comments;
  "lib/curiusCopy": typeof lib_curiusCopy;
  "lib/curiusExtras": typeof lib_curiusExtras;
  "lib/curiusPages": typeof lib_curiusPages;
  "lib/curiusSession": typeof lib_curiusSession;
  "lib/curiusSync": typeof lib_curiusSync;
  "lib/curiusTransport": typeof lib_curiusTransport;
  "lib/friendItems": typeof lib_friendItems;
  "lib/friendMarks": typeof lib_friendMarks;
  "lib/friends": typeof lib_friends;
  "lib/highlightLookup": typeof lib_highlightLookup;
  "lib/holds": typeof lib_holds;
  "lib/imports": typeof lib_imports;
  "lib/limits": typeof lib_limits;
  "lib/ratelimit": typeof lib_ratelimit;
  "lib/recency": typeof lib_recency;
  "lib/retries": typeof lib_retries;
  "lib/signInEmail": typeof lib_signInEmail;
  "lib/stats": typeof lib_stats;
  "lib/tagEdits": typeof lib_tagEdits;
  "lib/tags": typeof lib_tags;
  "lib/testUsers": typeof lib_testUsers;
  "lib/unread": typeof lib_unread;
  "lib/url": typeof lib_url;
  "lib/username": typeof lib_username;
  "lib/validators": typeof lib_validators;
  "lib/visibility": typeof lib_visibility;
  library: typeof library;
  migrations: typeof migrations;
  moderation: typeof moderation;
  search: typeof search;
  seed: typeof seed;
  tags: typeof tags;
  testing: typeof testing;
  users: typeof users;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  betterAuth: import("../betterAuth/_generated/component.js").ComponentApi<"betterAuth">;
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};
