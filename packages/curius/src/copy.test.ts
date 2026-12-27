import { describe, expect, test } from "bun:test";

import { pauseNotice } from "./copy";

describe("pauseNotice", () => {
	test("offers the login only when that is the problem", () => {
		expect(pauseNotice({ cause: "login", waiting: 0 }).link.href).toBe(
			"/connect/curius"
		);
		for (const cause of ["unreachable", "changed"] as const) {
			expect(pauseNotice({ cause, waiting: 0 }).link.href).toBe(
				"/settings#curius"
			);
		}
	});

	test("says first what is still public", () => {
		expect(pauseNotice({ cause: "login", waiting: 4, removing: 3 })).toEqual({
			text: "3 things you removed are still public on Curius. Log in and we'll remove them.",
			link: { label: "Log in to Curius", href: "/connect/curius" },
		});
		expect(
			pauseNotice({ cause: "unreachable", waiting: 1, removing: 1 }).text
		).toBe(
			"1 thing you removed is still public on Curius. We'll remove it as soon as we can."
		);
		expect(
			pauseNotice({ cause: "changed", waiting: 1, removing: 1 }).link.href
		).toStartWith("https://");
	});

	test("counts waiting saves", () => {
		expect(pauseNotice({ cause: "login", waiting: 1 }).text).toBe(
			"Syncing to Curius is paused. 1 save is waiting, safe in Gloss."
		);
		expect(pauseNotice({ cause: "unreachable", waiting: 3 }).text).toContain(
			"3 saves are safe in Gloss and will catch up."
		);
	});
});
