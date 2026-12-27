/**
 * Whether this page load is the tail end of a sign-in: Better-Auth sends
 * people back with a one-time token, which its provider strips from the URL
 * and exchanges for a session a moment later. Read at import time, before
 * that happens, so the login page can wait instead of flashing its form.
 */
export const isReturningFromSignIn = new URLSearchParams(
	window.location.search
).has("ott");
