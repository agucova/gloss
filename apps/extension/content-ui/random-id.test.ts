import { expect, it } from "bun:test";

import { randomId } from "./random-id";

it("makes a different version 4 UUID each time", () => {
	const ids = Array.from({ length: 200 }, randomId);
	expect(new Set(ids).size).toBe(ids.length);
	for (const id of ids) {
		expect(id).toMatch(
			/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/
		);
	}
});
