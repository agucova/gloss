import { describe, expect, test } from "bun:test";

import type { PauseCause } from "./copy";

import { addFailure, causeOf, isPaused, type Trouble } from "./health";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

function failAt(cause: PauseCause, first: number, ...later: number[]): Trouble {
	return later.reduce(
		(trouble, now) => addFailure(trouble, cause, now),
		addFailure(null, cause, first)
	);
}

describe("isPaused", () => {
	test("a login has to be missing twice, a minute apart", () => {
		expect(isPaused(failAt("login", 0), 0, HOUR)).toBe(false);
		expect(isPaused(failAt("login", 0, 5000), 0, HOUR)).toBe(false);
		expect(isPaused(failAt("login", 0, MINUTE), 0, HOUR)).toBe(true);
	});

	test("an outage shows after a day, or two hours with saves waiting", () => {
		const trouble = failAt("unreachable", 0, 1, HOUR);
		expect(isPaused(trouble, 0, 23 * HOUR)).toBe(false);
		expect(isPaused(trouble, 0, 24 * HOUR)).toBe(true);
		expect(isPaused(trouble, 2, HOUR)).toBe(false);
		expect(isPaused(trouble, 2, 2 * HOUR)).toBe(true);
		expect(isPaused(failAt("unreachable", 0, 1), 2, 2 * HOUR)).toBe(false);
	});

	test("an API change needs three failures over half an hour", () => {
		expect(isPaused(failAt("changed", 0, HOUR), 0, HOUR)).toBe(false);
		expect(isPaused(failAt("changed", 0, 1, 2), 0, HOUR)).toBe(false);
		expect(isPaused(failAt("changed", 0, 1, HOUR), 0, HOUR)).toBe(true);
	});

	test("a new cause starts counting from the beginning", () => {
		const outage = failAt("unreachable", 0, HOUR);
		expect(addFailure(outage, "changed", 2 * HOUR)).toEqual({
			cause: "changed",
			since: 2 * HOUR,
			lastAt: 2 * HOUR,
			failures: 1,
		});
	});
});

test("every failure has a cause to show", () => {
	expect(causeOf("login_required")).toBe("login");
	expect(causeOf("unreachable")).toBe("unreachable");
	expect(causeOf("unexpected_response")).toBe("changed");
	expect(causeOf("not_permitted")).toBe("changed");
});
