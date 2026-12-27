import { describe, expect, it } from "bun:test";

import { mergePages } from "../components/library/merge-pages";

const at = (...times: number[]) =>
	times.map((_creationTime) => ({ _creationTime }));

describe("mergePages", () => {
	it("holds back items older than the other list has loaded", () => {
		const merged = mergePages(
			{ items: at(100, 90), hasMore: true },
			{ items: at(95, 50, 10), hasMore: false }
		);
		expect(merged).toEqual(at(100, 95, 90));
	});

	it("shows everything once both lists are complete", () => {
		const merged = mergePages(
			{ items: at(100, 90), hasMore: false },
			{ items: at(95, 10), hasMore: false }
		);
		expect(merged).toEqual(at(100, 95, 90, 10));
	});
});
