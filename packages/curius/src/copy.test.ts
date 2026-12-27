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

	test("counts waiting saves", () => {
		expect(pauseNotice({ cause: "login", waiting: 1 }).text).toBe(
			"Syncing to Curius is paused. 1 save is waiting, safe in Gloss."
		);
		expect(pauseNotice({ cause: "unreachable", waiting: 3 }).text).toContain(
			"3 saves are safe in Gloss and will catch up."
		);
	});
});
