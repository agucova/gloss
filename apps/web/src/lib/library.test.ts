import { describe, expect, it } from "bun:test";

import { countPages, runForAll } from "../components/library/bulk";
import { hideDeleted } from "../components/library/hide-deleted";
import { describeChange, planChange } from "./audience-change";
import { readLibrarySearch } from "./library-search";

describe("hideDeleted", () => {
	const row: Parameters<typeof hideDeleted>[0] = {
		bookmark: { _id: "page" },
		highlights: { items: [{ _id: "a" }, { _id: "b" }], total: 12 },
	};

	it("keeps a page's highlights when the page is deleted", () => {
		expect(hideDeleted(row, new Set(["page"]))).toEqual({
			...row,
			bookmark: null,
		});
	});

	it("counts highlights that aren't loaded as still there", () => {
		expect(
			hideDeleted({ ...row, bookmark: null }, new Set(["a", "b"]))
		).toEqual({ bookmark: null, highlights: { items: [], total: 10 } });
	});

	it("drops a row once nothing of it is left", () => {
		const last = {
			bookmark: { _id: "page" },
			highlights: { items: [{ _id: "a" }], total: 1 },
		};
		expect(hideDeleted(last, new Set(["page", "a"]))).toBeNull();
		expect(hideDeleted(last, new Set(["elsewhere"]))).toBe(last);
	});
});

describe("changing who sees the selected pages", () => {
	const sent = { state: "sent", createdByGloss: true } as const;
	const pages = [
		{ visibility: "public", curius: sent },
		{ visibility: "public" },
		{ visibility: "friends" },
		{ visibility: "private" },
	] as const;

	it("names exact counts, and copies that would stay", () => {
		expect(describeChange(planChange(countPages(pages), "private"))).toEqual({
			title: "Make 3 saved pages visible only to you?",
			description:
				"2 are now seen by anyone, and 1 by your Gloss friends. Copies already on Curius stay there. You can delete them on Curius.",
			confirmLabel: "Hide 3 pages",
		});
	});

	it("doesn't mention Curius when nothing is hidden", () => {
		const { description } = describeChange(
			planChange(countPages(pages), "public")
		);
		expect(description).toBe(
			"1 is now seen by your Gloss friends, and 1 only by you."
		);
	});
});

describe("runForAll", () => {
	it("tries every item and returns those that failed", async () => {
		const items = Array.from({ length: 23 }, (_, index) => index + 1);
		const tried: number[] = [];
		const failed = await runForAll(items, async (item) => {
			tried.push(item);
			await Promise.resolve();
			if (item % 10 === 0) throw new Error("no");
		});
		expect(tried.toSorted((a, b) => a - b)).toEqual(items);
		expect(failed).toEqual([10, 20]);
	});
});

it("reads a numeric tag from an address as text", () => {
	expect(readLibrarySearch({ tag: 2024, friends: "yes" })).toEqual({
		tag: "2024",
		friends: undefined,
	});
});
