import { describe, expect, it } from "bun:test";

import type { Audience } from "../components/library/audience";

import {
	copyStatus,
	deletedWithHighlightsMessage,
	deleteHighlightsLabel,
	pageRemovedMessage,
	type CuriusAccess,
	deletedMessage,
	highlightDeleteLabel,
	leavesCopyBehind,
	STILL_THERE,
} from "../components/library/on-curius";

const on: CuriusAccess = { sends: true, removes: true, sync: "ok" };
// Sending turned off: Gloss can still take back what it sent.
const quiet = { ...on, sends: false };
const off = { ...quiet, removes: false };

const ours = { curius: { state: "sent", createdByGloss: true } } as const;
const theirs = { curius: { state: "sent", createdByGloss: false } } as const;

describe("deleting an item that may be on Curius", () => {
	it("takes along only highlights Gloss made and may remove", () => {
		expect(highlightDeleteLabel(ours, on)).toBe("Delete from Gloss and Curius");
		expect(highlightDeleteLabel(ours, off)).toBe("Delete");
		expect(highlightDeleteLabel(theirs, on)).toBe("Delete");
		expect(deletedMessage("highlight", ours, on)).toBe(
			"Deleted from Gloss. Removing it from Curius."
		);
	});

	it("still takes them along when new saves aren't sent", () => {
		expect(highlightDeleteLabel(ours, quiet)).toBe(
			"Delete from Gloss and Curius"
		);
	});

	it("says a copy is still public while its removal can't go out", () => {
		const removing = { curius: { ...ours.curius, removing: true } } as const;
		expect(copyStatus(removing, on)).toBe("Removing it from Curius");
		expect(copyStatus(removing, { ...on, sync: "login" })).toBe(
			"Still public on Curius. Log in and we'll remove it."
		);
		expect(copyStatus(removing, { ...on, sync: "trouble" })).toBe(
			"Still public on Curius. We'll remove it as soon as we can."
		);
		expect(deletedMessage("highlight", ours, { ...on, sync: "login" })).toBe(
			"Deleted from Gloss. Still public on Curius. Log in and we'll remove it."
		);
		expect(highlightDeleteLabel(removing, on)).toBe("Delete");
	});

	it("never says a page is gone from Curius", () => {
		expect(deletedMessage("bookmark", ours, on)).toBe("Page deleted.");
		expect(deletedMessage("bookmark", ours, off)).toBe(STILL_THERE);
	});

	it("says at once that imports and earlier Curius saves stay there", () => {
		for (const item of [theirs, { importSource: "curius" }]) {
			expect(deletedMessage("bookmark", item, on)).toBe(STILL_THERE);
			expect(deletedMessage("highlight", item, on)).toBe(STILL_THERE);
		}
	});

	it("does not mention Curius for what never got there", () => {
		const waiting = {
			curius: { state: "waiting", createdByGloss: false },
		} as const;
		expect(deletedMessage("bookmark", waiting, on)).toBe("Page deleted.");
		expect(deletedMessage("highlight", {}, on)).toBe("Highlight deleted.");
	});
});

describe("changing the audience of something on Curius", () => {
	const to = (visibility: Audience["visibility"], toCurius = false) =>
		({ visibility, toCurius }) as Audience;
	// On Curius only because a highlight on it is.
	const page = { ...ours, visibility: "friends", toCurius: false } as const;

	it("mentions the copy when the item is hidden from people", () => {
		expect(leavesCopyBehind(page, to("private"))).toBe(true);
		expect(leavesCopyBehind(page, to("friends"))).toBe(false);
		expect(leavesCopyBehind(page, to("public"))).toBe(false);
	});

	it("mentions it whenever the item stops being sent there", () => {
		const sent = { ...page, toCurius: true };
		expect(leavesCopyBehind(sent, to("public"))).toBe(true);
		expect(leavesCopyBehind(sent, to("private"))).toBe(true);
		expect(leavesCopyBehind(sent, to("public", true))).toBe(false);
	});

	it("says nothing when there is no copy", () => {
		expect(
			leavesCopyBehind({ visibility: "public", toCurius: true }, to("private"))
		).toBe(false);
	});
});

describe("deleting a page that has highlights", () => {
	const imported = { importSource: "curius" };

	it("says they are kept, and what stays on Curius", () => {
		expect(pageRemovedMessage({}, 3, on)).toBe(
			"Page removed. Its 3 highlights are kept."
		);
		expect(pageRemovedMessage(imported, 1, on)).toBe(
			"Page removed. Its highlight is kept. It's still on Curius."
		);
		// The server is asked first, and the answer comes in a second message.
		expect(pageRemovedMessage(ours, 1, on)).toBe(
			"Page removed. Its highlight is kept."
		);
	});

	it("names Curius on the button when copies there will go", () => {
		expect(deleteHighlightsLabel([{}, {}], on)).toBe("Delete them too");
		expect(deleteHighlightsLabel([imported], on)).toBe("Delete it too");
		expect(deleteHighlightsLabel([ours, {}], quiet)).toBe(
			"Delete them from Gloss and Curius"
		);
		expect(deleteHighlightsLabel([ours], off)).toBe("Delete it too");
	});

	it("tells apart copies that go and copies that stay", () => {
		expect(deletedWithHighlightsMessage([{}, {}], on)).toBe(
			"Deleted the page and its 2 highlights."
		);
		expect(
			deletedWithHighlightsMessage([ours, theirs, {}], {
				...on,
				sync: "login",
			})
		).toBe(
			"Deleted the page and its 3 highlights. Still public on Curius. Log in and we'll remove the highlights. 1 stays on Curius."
		);
		expect(deletedWithHighlightsMessage([theirs], on)).toBe(
			"Deleted the page and its highlight. It's still on Curius."
		);
	});
});
