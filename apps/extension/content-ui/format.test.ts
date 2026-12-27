import { describe, expect, it } from "bun:test";

import type { Comment } from "../utils/messages";

import { inOrder, savedTime } from "./format";

const note = (id: string, fields: Partial<Record<string, unknown>>) =>
	({
		_id: id,
		content: id,
		_creationTime: 1000,
		...fields,
	}) as never as Comment;

describe("savedTime", () => {
	it("prefers when something was written over when it was imported", () => {
		expect(savedTime({ _creationTime: 1000, savedAt: 5 })).toBe(5);
		expect(savedTime({ _creationTime: 1000 })).toBe(1000);
	});
});

describe("inOrder", () => {
	it("goes by when notes were written, and knows what a reply answers", () => {
		const ordered = inOrder([
			note("written here", { _creationTime: 500 }),
			note("imported, old", { savedAt: 10 }),
			note("reply", { savedAt: 20, parentId: "imported, old" }),
			note("reply to a deleted one", { savedAt: 30, parentId: "gone" }),
		]);
		expect(
			ordered.map((item) => [item.note.content, item.answers?.content])
		).toEqual([
			["imported, old", undefined],
			["reply", "imported, old"],
			["reply to a deleted one", undefined],
			["written here", undefined],
		]);
	});
});
