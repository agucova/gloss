import { describe, expect, it } from "bun:test";

import {
	type DemoHighlight,
	toSegments,
	usableRange,
} from "../components/landing/demo-highlights";

const TEXT = "one two three four";
const friend: DemoHighlight = { id: "f", start: 4, end: 7, author: "friend" };

describe("landing demo", () => {
	it("splits text around highlights without losing any", () => {
		const segments = toSegments(TEXT, [
			{ id: "y", start: 14, end: 18, author: "you" },
			friend,
		]);
		expect(segments.map((s) => s.text).join("")).toBe(TEXT);
		expect(segments.filter((s) => s.highlight).map((s) => s.text)).toEqual([
			"two",
			"four",
		]);
	});

	it("trims selections and refuses overlaps and blanks", () => {
		expect(usableRange(TEXT, 7, 14, [friend])).toEqual({ start: 8, end: 13 });
		expect(usableRange(TEXT, 0, 6, [friend])).toBeNull();
		expect(usableRange(TEXT, 7, 8, [friend])).toBeNull();
	});
});
