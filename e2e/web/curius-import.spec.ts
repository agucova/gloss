/**
 * Tags and comments brought over from Curius: parts of scenarios 1 and 5 of
 * docs/curius-experience.md. The rest of importing is in extension/curius.
 */

import type { TestUser } from "../fixtures/backend";

import { api } from "../../convex/_generated/api";
import {
	connectCurius,
	curius,
	type CuriusBookmark,
	importFinished,
} from "../fixtures/curius";
import { addHighlight, befriend, highlightsOn, userId } from "../fixtures/data";
import { expect, test } from "../fixtures/web";

const URL = "https://example.com/essay";
const WRITTEN = Date.parse("2023-05-06T07:08:09.000Z");

const essay = (mention = ""): CuriusBookmark => ({
	url: URL,
	title: "An essay",
	tags: ["philosophy", "to keep"],
	highlights: ["A line worth noting", "A line others noted"],
	comments: [
		{
			on: 0,
			text: `My own thought ${mention}`.trim(),
			createdAt: new Date(WRITTEN).toISOString(),
		},
		{ on: 0, text: "A second thought", replyTo: 0 },
	],
	commented: [1],
});

const status = (user: TestUser) =>
	user.client.query(api.curius.getConnectionStatus, {});

async function missingFrom(user: TestUser) {
	const connection = await status(user);
	return connection.connected ? connection.missing : [];
}

async function pageOf(user: TestUser) {
	const page = await user.client.query(api.bookmarks.checkUrl, { url: URL });
	if (!page) throw new Error("The page was not imported");
	return page;
}

const tagsOf = async (user: TestUser) =>
	(await pageOf(user)).tags.map(({ name }) => name).toSorted();

/** The comments `viewer` sees on the highlight with these words. */
async function commentsOn(viewer: TestUser, text: string) {
	const highlight = (await highlightsOn(viewer, URL)).find(
		(candidate) => candidate.text === text
	);
	return highlight
		? viewer.client.query(api.comments.getForHighlight, {
				highlightId: highlight._id,
			})
		: [];
}

const textsOn = async (viewer: TestUser, text: string) =>
	(await commentsOn(viewer, text))
		.filter(({ deletedAt }) => !deletedAt)
		.map(({ content }) => content);

async function importAgain(user: TestUser): Promise<void> {
	const before = (await curius(user)).requests.length;
	await user.client.mutation(api.curius.importAgain, {});
	await expect
		.poll(async () => (await curius(user)).requests.length)
		.toBeGreaterThan(before);
	await importFinished(user);
}

test("1: tags and your own comments arrive, with their dates and without telling anyone", async ({
	newUser,
}) => {
	const [ada, ben] = await Promise.all([newUser("Ada"), newUser("Ben")]);
	await befriend(ada, ben);
	await connectCurius(ada, { library: [essay(`@${ben.username}`)] });

	expect(await tagsOf(ada)).toEqual(["philosophy", "to keep"]);
	const [first, second] = await commentsOn(ada, "A line worth noting");
	expect(first).toMatchObject({
		content: `My own thought @${ben.username}`,
		savedAt: WRITTEN,
		mentions: [],
	});
	expect(second).toMatchObject({
		content: "A second thought",
		parentId: first?._id,
	});

	// Someone else's comment is theirs, so it is only listed as left behind.
	expect(await textsOn(ada, "A line others noted")).toEqual([]);
	expect(await status(ada)).toMatchObject({
		missing: [{ url: URL, reason: "comment" }],
	});
	expect((await curius(ada)).writes).toEqual([]);
});

test("1: a comment is seen only by those who see its highlight", async ({
	newUser,
}) => {
	const people = ["Ada", "Friend", "Stranger"].map((name) => newUser(name));
	const [ada, friend, stranger] = await Promise.all(people);
	if (!ada || !friend || !stranger) throw new Error("Not enough people");
	await befriend(ada, friend);
	await connectCurius(ada, { library: [essay()], visibility: "friends" });
	const [highlight] = (await highlightsOn(ada, URL)).filter(
		({ text }) => text === "A line worth noting"
	);
	if (!highlight) throw new Error("The highlight was not imported");
	const seenBy = (viewer: TestUser) =>
		viewer.client.query(api.comments.getForHighlight, {
			highlightId: highlight._id,
		});
	expect(await seenBy(friend)).toHaveLength(2);
	expect(await seenBy(stranger)).toEqual([]);

	await ada.client.mutation(api.highlights.update, {
		id: highlight._id,
		visibility: "private",
	});
	expect(await seenBy(friend)).toEqual([]);
});

/** Have the same page and words in Gloss before importing. */
async function saveInGloss(
	user: TestUser,
	visibility: "private" | "friends" | "public"
) {
	await user.client.mutation(api.bookmarks.create, {
		url: URL,
		title: "Saved in Gloss",
		visibility,
	});
	return addHighlight(user, URL, "A line worth noting", visibility);
}

const highlightAudiences = async (user: TestUser) =>
	(await highlightsOn(user, URL))
		.filter(({ text }) => text === "A line worth noting")
		.map(({ visibility }) => visibility);

test("1: a private import adds nothing to what others already see", async ({
	newUser,
}) => {
	const [ada, stranger] = await Promise.all([
		newUser("Ada"),
		newUser("Stranger"),
	]);
	const { _id: highlightId } = await saveInGloss(ada, "public");
	await connectCurius(ada, { library: [essay()], visibility: "private" });

	for (const viewer of [ada, stranger]) {
		expect(
			await viewer.client.query(api.comments.getForHighlight, { highlightId })
		).toEqual([]);
	}
	expect(await tagsOf(ada)).toEqual([]);
	expect((await pageOf(ada)).visibility).toBe("public");
	expect(await highlightAudiences(ada)).toEqual(["public"]);
	expect(await missingFrom(ada)).toContainEqual({
		url: URL,
		reason: "audience",
	});
});

for (const existing of ["private", "friends"] as const) {
	test(`1: a friends import adds to what is already ${existing}, and leaves its audience`, async ({
		newUser,
	}) => {
		const ada = await newUser("Ada");
		await saveInGloss(ada, existing);
		await connectCurius(ada, { library: [essay()], visibility: "friends" });
		expect(await textsOn(ada, "A line worth noting")).toEqual([
			"My own thought",
			"A second thought",
		]);
		expect(await tagsOf(ada)).toEqual(["philosophy", "to keep"]);
		expect((await pageOf(ada)).visibility).toBe(existing);
		expect(await highlightAudiences(ada)).toEqual([existing]);
	});
}

test("1: the note on a public page is seen by its owner alone", async ({
	newUser,
}) => {
	const [ada, friend, stranger] = await Promise.all([
		newUser("Ada"),
		newUser("Friend"),
		newUser("Stranger"),
	]);
	await befriend(ada, friend);
	await saveInGloss(ada, "public");
	const note = "secret-note";
	await connectCurius(ada, {
		library: [{ ...essay(), note }],
		visibility: "public",
	});
	expect((await pageOf(ada)).note).toBe(note);

	const adaId = await userId(ada);
	const paginationOpts = { numItems: 50, cursor: null };
	for (const { client } of [friend, stranger]) {
		const profile = await client.query(api.users.getUserBookmarks, {
			userId: adaId,
			paginationOpts,
		});
		// The page itself is visible, so a leak would show.
		expect(JSON.stringify(profile)).toContain(URL);
		const answers = [
			profile,
			await client.query(api.feed.home, { limit: 50 }),
			await client.query(api.feed.feedBookmarks, { paginationOpts }),
			await client.query(api.search.search, { q: note }),
		];
		expect(JSON.stringify(answers)).not.toContain(note);
	}
});

test("1: a private import still brings a note to a public page, once", async ({
	newUser,
}) => {
	const [ada, ben] = await Promise.all([newUser("Ada"), newUser("Ben")]);
	await saveInGloss(ada, "public");
	await connectCurius(ada, {
		library: [{ ...essay(), note: "First note" }],
		visibility: "private",
	});
	expect((await pageOf(ada)).note).toBe("First note");
	expect(await tagsOf(ada)).toEqual([]);
	expect(await textsOn(ada, "A line worth noting")).toEqual([]);
	expect(await missingFrom(ada)).toContainEqual({
		url: URL,
		reason: "audience",
	});
	await curius(ada, { library: [{ ...essay(), note: "Changed there" }] });
	await importAgain(ada);
	expect((await pageOf(ada)).note).toBe("First note");

	// With nothing else to bring, nothing was left behind.
	await saveInGloss(ben, "public");
	await connectCurius(ben, {
		library: [{ url: URL, title: "An essay", note: "Only a note" }],
		visibility: "private",
	});
	expect((await pageOf(ben)).note).toBe("Only a note");
	expect(await missingFrom(ben)).toEqual([]);
});

test("5: importing again respects what was removed and doubles nothing", async ({
	newUser,
}) => {
	const ada = await newUser("Ada");
	await connectCurius(ada, { library: [essay()] });
	await ada.client.mutation(api.bookmarks.update, {
		id: (await pageOf(ada))._id,
		tags: ["to keep"],
	});
	const [first] = await commentsOn(ada, "A line worth noting");
	if (!first) throw new Error("The comment was not imported");
	await ada.client.mutation(api.comments.update, {
		id: first._id,
		content: "Reworded in Gloss",
	});

	// A tag added on Curius since then does come over.
	const changed = { ...essay(), tags: ["philosophy", "to keep", "new"] };
	await curius(ada, { library: [changed] });
	await importAgain(ada);
	expect(await tagsOf(ada)).toEqual(["new", "to keep"]);
	expect(await textsOn(ada, "A line worth noting")).toEqual([
		"Reworded in Gloss",
		"A second thought",
	]);

	const [, second] = await commentsOn(ada, "A line worth noting");
	if (!second) throw new Error("The second comment is missing");
	await ada.client.mutation(api.comments.remove, { id: second._id });
	await importAgain(ada);
	expect(await textsOn(ada, "A line worth noting")).toEqual([
		"Reworded in Gloss",
	]);
});

test("5: undoing an import keeps comments that were edited or answered", async ({
	newUser,
}) => {
	const [ada, ben] = await Promise.all([newUser("Ada"), newUser("Ben")]);
	await befriend(ada, ben);
	await connectCurius(ada, {
		library: [
			{
				url: URL,
				highlights: ["Edited", "Answered", "Untouched"],
				comments: [
					{ on: 0, text: "Before editing" },
					{ on: 1, text: "Has an answer" },
					{ on: 2, text: "Left alone" },
				],
			},
		],
	});
	const [edited] = await commentsOn(ada, "Edited");
	const [answered] = await commentsOn(ben, "Answered");
	if (!edited || !answered) throw new Error("Comments were not imported");
	await ada.client.mutation(api.comments.update, {
		id: edited._id,
		content: "After editing",
	});
	await ben.client.mutation(api.comments.create, {
		highlightId: answered.highlightId,
		parentId: answered._id,
		content: "Ben's answer",
	});

	await ada.client.mutation(api.curius.undoImport, {});
	await expect
		.poll(async () =>
			(await highlightsOn(ada, URL)).map(({ text }) => text).toSorted()
		)
		.toEqual(["Answered", "Edited"]);
	expect(await textsOn(ada, "Edited")).toEqual(["After editing"]);
	expect(await textsOn(ada, "Answered")).toEqual([
		"Has an answer",
		"Ben's answer",
	]);
});
