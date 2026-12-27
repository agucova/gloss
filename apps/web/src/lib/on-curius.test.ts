import { describe, expect, it } from "bun:test";

import { deletedMessage, deleteLabel } from "../components/library/on-curius";

const ours = { curius: { state: "sent", createdByGloss: true } } as const;
const theirs = { curius: { state: "sent", createdByGloss: false } } as const;

describe("deleting an item that may be on Curius", () => {
	it("promises to delete there only what Gloss made and may remove", () => {
		expect(deleteLabel(ours, true)).toBe("Delete from Gloss and Curius");
		expect(deletedMessage("highlight", ours, true)).toBe(
			"Deleted from Gloss and Curius"
		);
	});

	it("says it stays there once saving to Curius is off", () => {
		expect(deleteLabel(ours, false)).toBe("Delete");
		expect(deletedMessage("highlight", ours, false)).toContain(
			"still on Curius"
		);
	});

	it("says bookmarks, imports and earlier Curius saves stay there", () => {
		for (const item of [theirs, { importSource: "curius" }]) {
			expect(deleteLabel(item, true)).toBe("Delete");
			expect(deletedMessage("bookmark", item, true)).toContain(
				"still on Curius"
			);
		}
	});

	it("does not mention Curius for what never got there", () => {
		const waiting = {
			curius: { state: "waiting", createdByGloss: false },
		} as const;
		expect(deletedMessage("bookmark", waiting, true)).toBe("Bookmark deleted");
		expect(deletedMessage("highlight", {}, true)).toBe("Highlight deleted");
	});
});
