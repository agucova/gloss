import { describe, expect, test } from "bun:test";

import { lookUpPage } from "./page-lookup";
import { hashPage } from "./url";

const PAGE = "https://example.com/private/diary?id=42";

describe("lookUpPage", () => {
	test("tells the server four characters and nothing else", async () => {
		const { args } = await lookUpPage(PAGE);
		expect(Object.keys(args)).toEqual(["urlHashPrefix"]);
		expect(args.urlHashPrefix).toMatch(/^[0-9a-f]{4}$/);
		expect((await hashPage(PAGE)).startsWith(args.urlHashPrefix)).toBe(true);
	});

	test("drops entries of other pages with the same prefix", async () => {
		const lookup = await lookUpPage(PAGE);
		const urlHash = await hashPage(PAGE);
		const neighbor = `${lookup.args.urlHashPrefix}${"0".repeat(60)}`;
		const answer = lookup.pick({
			items: [
				{ urlHash: neighbor, id: 1 },
				{ urlHash, id: 2 },
			],
			truncated: false,
		});
		expect(answer).toEqual({ items: [{ urlHash, id: 2 }], incomplete: false });
	});

	test("passes on that the answer was cut short", async () => {
		const lookup = await lookUpPage(PAGE);
		expect(lookup.pick({ items: [], truncated: true })).toEqual({
			items: [],
			incomplete: true,
		});
	});
});
