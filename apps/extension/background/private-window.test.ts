import { expect, test } from "bun:test";

import type { Message } from "../utils/messages";

import { answerInPrivate, keepToOwner } from "./private-window";

const url = "https://example.com/a";

test("pages are never looked up", () => {
	expect(answerInPrivate({ type: "LOAD_HIGHLIGHTS", url })).toEqual({
		highlights: [],
		incomplete: false,
	});
	expect(answerInPrivate({ type: "LOAD_CURIUS_BRIDGE", url })).toEqual({
		highlights: [],
	});
	// "Not saved" would be a claim nobody checked.
	expect(answerInPrivate({ type: "GET_BOOKMARK_STATUS", url })).toHaveProperty(
		"error"
	);
	expect(answerInPrivate({ type: "SYNC_USER_SETTINGS" })).toBeNull();
});

test("what is saved on purpose is for its owner, unless they chose otherwise", () => {
	const save: Message = { type: "SAVE_BOOKMARK", url, toCurius: true };
	expect(keepToOwner(save)).toMatchObject({
		visibility: "private",
		toCurius: false,
	});
	const chosen: Message = { ...save, visibility: "friends" };
	expect(keepToOwner(chosen)).toBe(chosen);
});

test("the extension's account is left alone", () => {
	const cookie = "better-auth.session_token=someone-else";
	expect(answerInPrivate({ type: "SYNC_SESSION", cookie })).toEqual({
		success: true,
	});
	expect(answerInPrivate({ type: "WEB_SIGNED_OUT" })).toEqual({
		success: true,
	});
	expect(answerInPrivate({ type: "CURIUS_START" })).toEqual({
		error: "private_window",
	});
	expect(answerInPrivate({ type: "CURIUS_CANCEL" })).toEqual({ ok: true });
});
