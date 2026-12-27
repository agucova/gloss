import { expect, test } from "bun:test";

import { summarize } from "./people-here";

const mark = (id: string, isOwn = false, anchored = true) => ({
	id,
	text: id,
	isOwn,
	anchored,
});
const by = (userId: string, name: string) => ({ userId, user: { name } });

test("names each friend once, and shows the first of theirs that was found", () => {
	const summary = summarize(
		{
			highlights: [mark("mine", true), mark("gone", false, false), mark("b")],
			incomplete: false,
		},
		{
			highlights: [
				by("me", "Ada"),
				by("1", "Ines"),
				by("1", "Ines"),
				by("2", "Ruth"),
			],
			incomplete: false,
		},
		"me"
	);
	expect(summary.summary).toBe("Ines and Ruth have highlights here.");
	expect(summary.people).toHaveLength(2);
	expect(summary.showId).toBe("b");
});

test("with only your own, counts them", () => {
	const summary = summarize(
		{ highlights: [mark("mine", true)], incomplete: false },
		{ highlights: [by("me", "Ada")], incomplete: false },
		"me"
	);
	expect(summary.summary).toBe("You have 1 highlight here.");
	expect(summary.showId).toBe("mine");
});

test("never claims an empty page when something didn't load", () => {
	const page = { highlights: [], incomplete: false };
	expect(summarize(page, null, "me")).toMatchObject({
		summary: null,
		incomplete: true,
	});
	expect(summarize(null, null, "me").needsReload).toBe(true);
});
