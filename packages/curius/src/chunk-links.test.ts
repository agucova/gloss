import { describe, expect, test } from "bun:test";

import { chunkLinks } from "./chunk-links";

const link = (url: string, highlights: number) => ({
	url,
	favorite: false,
	toRead: false,
	highlights: Array.from({ length: highlights }, (_, i) => ({
		externalId: `${url}-${i}`,
		rawHighlight: "text",
		leftContext: "",
		rightContext: "",
	})),
});

describe("chunkLinks", () => {
	test("respects the link limit", () => {
		const links = ["a", "b", "c", "d", "e"].map((url) => link(url, 0));
		expect(chunkLinks(links, 2, 10).map((c) => c.length)).toEqual([2, 2, 1]);
	});

	test("starts a new call before exceeding the highlight limit", () => {
		const chunks = chunkLinks([link("a", 6), link("b", 6)], 50, 10);
		expect(chunks.map((c) => c.map((l) => l.url))).toEqual([["a"], ["b"]]);
	});

	test("splits an oversized link without losing or repeating anything", () => {
		const chunks = chunkLinks([link("a", 25)], 50, 10);
		const ids = chunks.flat().flatMap((l) => l.highlights);
		expect(chunks).toHaveLength(3);
		expect(new Set(ids.map((h) => h.externalId)).size).toBe(25);
		expect(ids).toHaveLength(25);
	});

	test("empty in, empty out", () => {
		expect(chunkLinks([])).toEqual([]);
	});
});
