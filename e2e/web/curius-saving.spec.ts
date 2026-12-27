/**
 * What Gloss's server sends to Curius, and what it never does: scenarios 6, 9
 * and 13 to 19 of docs/curius-experience.md.
 *
 * To show that something is not sent, these save a control item afterwards and
 * wait for that one to arrive.
 */

import type { TestUser } from "../fixtures/backend";

import { api } from "../../convex/_generated/api";
import {
	beginConnect,
	connectCurius,
	curius,
	curiusAccount,
	type CuriusSetup,
	importFinished,
} from "../fixtures/curius";
import { addBookmark, addHighlight, befriend, userId } from "../fixtures/data";
import { expect, test } from "../fixtures/web";

const page = (name: string) => `https://example.com/${name}`;
const AT_ONCE = { graceMs: 0 };

/** Connected, with new saves going to Curius right away. */
const connectSaving = (user: TestUser, setup: CuriusSetup = {}) =>
	connectCurius(user, {
		savingToCurius: true,
		sendNewSaves: true,
		timings: AT_ONCE,
		...setup,
	});

/** What was written to Curius, as "procedure what". */
async function writes(user: TestUser): Promise<string[]> {
	return (await curius(user)).writes.map(
		({ procedure, input }) =>
			`${procedure} ${String(input.text ?? input.url ?? input.id)}`
	);
}

/** Save and ask for it to go to Curius, so that not sending it is a decision. */
const shareHighlight = (
	user: TestUser,
	url: string,
	text: string,
	visibility: "private" | "friends" | "public"
) => addHighlight(user, url, text, visibility, true);
const shareBookmark = (
	user: TestUser,
	bookmark: { url: string; title: string; tags?: string[] }
) => addBookmark(user, { ...bookmark, toCurius: true });

const CONTROL = "highlight.saveSnippet Control";

/** Save something that is sent, and return everything written by then. */
async function writesUpToControl(user: TestUser): Promise<string[]> {
	await shareHighlight(user, page("control"), "Control", "public");
	await expect.poll(() => writes(user)).toContain(CONTROL);
	return writes(user);
}

const status = (user: TestUser) =>
	user.client.query(api.curius.getConnectionStatus, {});

const highlightsOf = async (user: TestUser) =>
	(
		await user.client.query(api.highlights.listMine, {
			paginationOpts: { numItems: 100, cursor: null },
		})
	).page;

test("new highlights and pages are sent once, with their words and place", async ({
	newUser,
}) => {
	const ada = await newUser("Ada");
	await connectSaving(ada);
	await shareHighlight(ada, page("friends"), "Shared with friends", "friends");
	await shareHighlight(ada, page("public"), "Shared with anyone", "public");
	await shareBookmark(ada, { url: page("saved"), title: "A saved page" });
	await expect.poll(() => writes(ada)).toHaveLength(3);
	expect((await writes(ada)).toSorted()).toEqual([
		`bookmark.create ${page("saved")}`,
		"highlight.saveSnippet Shared with anyone",
		"highlight.saveSnippet Shared with friends",
	]);
	const { library } = await curius(ada);
	expect(library.find(({ url }) => url === page("saved"))?.title).toBe(
		"A saved page"
	);
});

test("only audiences that include Curius are sent", async ({ newUser }) => {
	const ada = await newUser("Ada");
	await connectSaving(ada);
	await expect(
		shareHighlight(ada, page("a"), "Only me", "private")
	).rejects.toThrow();
	await addHighlight(ada, page("a"), "Only me", "private");
	for (const [index, toCurius] of [false, undefined].entries()) {
		for (const visibility of ["friends", "public"] as const) {
			const name = `${visibility}-${index}`;
			await addHighlight(ada, page(name), name, visibility, toCurius);
		}
		await addBookmark(ada, {
			url: page(`bookmark-${index}`),
			title: "Left out of Curius",
			toCurius,
		});
	}
	await shareBookmark(ada, {
		url: page("d"),
		title: "To read",
		tags: ["to-read"],
	});
	expect(await writesUpToControl(ada)).toEqual([CONTROL]);
});

test("pages made private while waiting are not sent", async ({ newUser }) => {
	const ada = await newUser("Ada");
	await connectSaving(ada, { timings: { graceMs: 4000 } });
	const { _id: id } = await shareBookmark(ada, {
		url: page("a"),
		title: "Private",
	});
	await ada.client.mutation(api.bookmarks.update, {
		id,
		visibility: "private",
	});
	await ada.client.mutation(api.users.updateSettings, {
		bookmarksVisibility: "private",
	});
	await expect(
		shareBookmark(ada, { url: page("b"), title: "Private too" })
	).rejects.toThrow();
	expect(await writesUpToControl(ada)).toEqual([CONTROL]);
});

test("importing as Only me keeps pages and highlights private", async ({
	newUser,
}) => {
	const ada = await newUser("Ada");
	await curius(ada, {
		account: curiusAccount(ada),
		library: [{ url: page("a"), title: "Mine", highlights: ["My line"] }],
	});
	await beginConnect(ada);
	await ada.client.mutation(api.curius.confirmConnect, {
		visibility: "private",
	});
	await importFinished(ada);
	const { page: pages } = await ada.client.query(api.bookmarks.list, {
		paginationOpts: { numItems: 10, cursor: null },
	});
	expect(pages.map(({ visibility }) => visibility)).toEqual(["private"]);
	expect((await highlightsOf(ada)).map(({ visibility }) => visibility)).toEqual(
		["private"]
	);
});

test("15: deleting a page never asks Curius, and says it is still there", async ({
	newUser,
	signIn,
}) => {
	const ada = await newUser("Ada");
	await connectSaving(ada);
	await shareBookmark(ada, { url: page("a"), title: "Sent page" });
	await expect.poll(() => writes(ada)).toHaveLength(1);
	const library = await signIn(ada);
	await library.goto("/library");
	const saved = library.getByText("Sent page");
	await saved.hover();
	await library.getByRole("button", { name: "More actions" }).click();
	await library.getByRole("menuitem", { name: "Delete", exact: true }).click();
	await expect(library.getByText(/still on Curius/)).toBeVisible();
	await expect
		.poll(() => ada.client.query(api.bookmarks.checkUrl, { url: page("a") }))
		.toBeNull();
	expect(await writesUpToControl(ada)).toEqual([
		`bookmark.create ${page("a")}`,
		CONTROL,
	]);
});

test("tags and notes stay in Gloss", async ({ newUser }) => {
	const ada = await newUser("Ada");
	await connectSaving(ada);
	await shareBookmark(ada, {
		url: page("a"),
		title: "Tagged",
		tags: ["secret-tag"],
	});
	const highlight = await shareHighlight(ada, page("b"), "Noted", "public");
	await ada.client.mutation(api.comments.create, {
		highlightId: highlight._id,
		content: "secret-note",
	});
	await writesUpToControl(ada);
	await expect.poll(() => writes(ada)).toHaveLength(3);
	expect(JSON.stringify((await curius(ada)).writes)).not.toMatch(/secret-/);
});

test("a page queued to read later is withdrawn", async ({ newUser }) => {
	const ada = await newUser("Ada");
	await connectSaving(ada, { timings: { graceMs: 5000 } });
	const saved = await shareBookmark(ada, { url: page("a"), title: "Later" });
	await ada.client.mutation(api.bookmarks.toggleReadLater, { id: saved._id });
	// Once read, it still isn't sent.
	await ada.client.mutation(api.bookmarks.toggleReadLater, { id: saved._id });
	await ada.client.mutation(api.bookmarks.update, {
		id: saved._id,
		title: "Read",
	});
	expect(await writesUpToControl(ada)).toEqual([CONTROL]);
});

test("nothing saved before connecting, or without a yes, is ever sent", async ({
	newUser,
}) => {
	const [ada, ben] = await Promise.all([newUser("Ada"), newUser("Ben")]);
	await shareHighlight(ada, page("before"), "Before connecting", "public");
	// Connected while the question could be asked, and wasn't answered.
	await connectCurius(ada, { savingToCurius: true, timings: AT_ONCE });
	expect(await status(ada)).toMatchObject({ sendNewSaves: null });
	await shareHighlight(ada, page("unasked"), "Before answering", "public");

	await connectSaving(ben, {});
	await ben.client.mutation(api.curius.setSendNewSaves, { on: false });
	await shareHighlight(ben, page("no"), "After saying no", "public");

	for (const user of [ada, ben]) {
		await user.client.mutation(api.curius.setSendNewSaves, { on: true });
		expect(await writesUpToControl(user)).toEqual([CONTROL]);
	}
});

test("imports are never sent back, even once edited", async ({ newUser }) => {
	const ada = await newUser("Ada");
	await connectSaving(ada, {
		library: [
			{ url: page("imported"), title: "Imported", highlights: ["From Curius"] },
		],
	});
	const [imported] = await highlightsOf(ada);
	const bookmark = await ada.client.query(api.bookmarks.checkUrl, {
		url: page("imported"),
	});
	if (!imported || !bookmark) throw new Error("Nothing was imported");
	// Twice, since the first edit is what makes an import the user's own.
	for (const visibility of ["public", "friends"] as const) {
		await ada.client.mutation(api.highlights.update, {
			id: imported._id,
			visibility,
			toCurius: true,
		});
		await ada.client.mutation(api.bookmarks.update, {
			id: bookmark._id,
			title: `Now ${visibility}`,
			toCurius: true,
		});
	}
	expect(await writesUpToControl(ada)).toEqual([CONTROL]);

	await ada.client.mutation(api.highlights.remove, { id: imported._id });
	await ada.client.mutation(api.bookmarks.remove, { id: bookmark._id });
	await shareHighlight(ada, page("control"), "Second control", "public");
	const second = "highlight.saveSnippet Second control";
	await expect.poll(() => writes(ada)).toContain(second);
	expect(await writes(ada)).toEqual([CONTROL, second]);
	expect((await curius(ada)).library[0]?.highlights).toEqual(["From Curius"]);
});

const SECOND_THOUGHTS: Record<
	string,
	(
		user: TestUser,
		id: Awaited<ReturnType<typeof shareHighlight>>["_id"]
	) => unknown
> = {
	"making it private": (user, id) =>
		user.client.mutation(api.highlights.update, { id, visibility: "private" }),
	"leaving out Curius": (user, id) =>
		user.client.mutation(api.highlights.update, { id, toCurius: false }),
	"deleting it": (user, id) =>
		user.client.mutation(api.highlights.remove, { id }),
	"turning sending off and on": async (user) => {
		await user.client.mutation(api.curius.setSendNewSaves, { on: false });
		await user.client.mutation(api.curius.setSendNewSaves, { on: true });
	},
};

for (const [name, change] of Object.entries(SECOND_THOUGHTS)) {
	test(`18: ${name} soon after saving means it is never sent`, async ({
		newUser,
	}) => {
		const ada = await newUser("Ada");
		await connectSaving(ada, { timings: { graceMs: 5000 } });
		const { _id } = await shareHighlight(ada, page("a"), "Regretted", "public");
		expect(await status(ada)).toMatchObject({ sync: { waiting: 1 } });
		await change(ada, _id);
		expect(await status(ada)).toMatchObject({ sync: { waiting: 0 } });
		expect(await writesUpToControl(ada)).toEqual([CONTROL]);
	});
}

test("a save stopped by turning sending off isn't sent by a later edit", async ({
	newUser,
}) => {
	const ada = await newUser("Ada");
	await connectSaving(ada, { timings: { graceMs: 5000 } });
	const { _id } = await shareHighlight(ada, page("a"), "Regretted", "public");
	await ada.client.mutation(api.curius.setSendNewSaves, { on: false });
	await ada.client.mutation(api.curius.setSendNewSaves, { on: true });
	await ada.client.mutation(api.highlights.update, {
		id: _id,
		visibility: "friends",
	});
	expect(await writesUpToControl(ada)).toEqual([CONTROL]);
});

test("making something private and public again doesn't send it", async ({
	newUser,
}) => {
	const ada = await newUser("Ada");
	await connectSaving(ada, { timings: { graceMs: 4000 } });
	const { _id: id } = await shareHighlight(ada, page("a"), "Hidden", "public");
	for (const visibility of ["private", "public"] as const) {
		await ada.client.mutation(api.highlights.update, { id, visibility });
	}
	expect(await writesUpToControl(ada)).toEqual([CONTROL]);
});

test("19: closing saving stops what is waiting and keeps it in Gloss", async ({
	newUser,
}) => {
	const ada = await newUser("Ada");
	await connectSaving(ada, { timings: { graceMs: 3000 } });
	await shareHighlight(ada, page("a"), "Waiting", "public");
	await curius(ada, { savingToCurius: false });
	await shareHighlight(ada, page("b"), "While closed", "public");
	await expect(
		ada.client.mutation(api.curius.setSendNewSaves, { on: true })
	).rejects.toThrow();

	// Another person's save, made later with the same wait, has gone by now.
	const ben = await newUser("Ben");
	await connectSaving(ben, { timings: { graceMs: 3000 } });
	await writesUpToControl(ben);
	expect(await writes(ada)).toEqual([]);
	expect((await highlightsOf(ada)).map(({ text }) => text)).toEqual([
		"While closed",
		"Waiting",
	]);
});

test("disconnecting drops what is waiting", async ({ newUser }) => {
	const ada = await newUser("Ada");
	await connectSaving(ada, { timings: { graceMs: 4000 } });
	await shareHighlight(ada, page("a"), "Waiting", "public");
	await ada.client.mutation(api.curius.disconnect, {});
	expect(await status(ada)).toMatchObject({ connected: false });
	await connectSaving(ada, { timings: { graceMs: 4000 } });
	expect(await writesUpToControl(ada)).toEqual([CONTROL]);
});

test("14: a save that failed is sent once, and importing doesn't double it", async ({
	newUser,
}) => {
	const ada = await newUser("Ada");
	await connectSaving(ada);
	await curius(ada, { failWith: 503 });
	await shareHighlight(ada, page("a"), "Retried", "public");
	await expect
		.poll(async () =>
			(await curius(ada)).requests.some(({ status: code }) => code === 503)
		)
		.toBe(true);
	expect(await status(ada)).toMatchObject({ sync: { waiting: 1 } });

	// Importing works again, which is what tells Gloss that Curius is back.
	await curius(ada, { failWith: null });
	await ada.client.mutation(api.curius.importAgain, {});
	await expect
		.poll(async () => (await curius(ada)).library)
		.toEqual([expect.objectContaining({ highlights: ["Retried"] })]);
	await importFinished(ada);

	await ada.client.mutation(api.curius.importAgain, {});
	await importFinished(ada);
	expect((await highlightsOf(ada)).map(({ text }) => text)).toEqual([
		"Retried",
	]);
	expect((await curius(ada)).library).toHaveLength(1);
});

test("15: deleting asks Curius only about copies that Gloss made", async ({
	newUser,
}) => {
	const ada = await newUser("Ada");
	await connectSaving(ada, {
		library: [{ url: page("a"), highlights: ["Imported"] }],
	});
	// Saved on Curius since the import, and then again in Gloss.
	await curius(ada, {
		library: [{ url: page("a"), highlights: ["Imported", "There first"] }],
	});
	const there = await shareHighlight(ada, page("a"), "There first", "public");
	const mine = await shareHighlight(ada, page("a"), "Made in Gloss", "public");
	const stateOf = async (id: string) =>
		(await highlightsOf(ada)).find((highlight) => highlight._id === id)?.curius;
	await expect
		.poll(() => stateOf(mine._id))
		.toEqual({ state: "sent", createdByGloss: true });
	await expect
		.poll(() => stateOf(there._id))
		.toEqual({ state: "sent", createdByGloss: false });

	for (const { _id } of await highlightsOf(ada)) {
		await ada.client.mutation(api.highlights.remove, { id: _id });
	}
	await expect
		.poll(async () => (await curius(ada)).library[0]?.highlights)
		.toEqual(["Imported", "There first", null]);
	await writesUpToControl(ada);
	expect((await curius(ada)).library[0]?.highlights).toEqual([
		"Imported",
		"There first",
		null,
	]);
});

test("17: a save held too long waits for a decision", async ({ newUser }) => {
	const [ada, ben] = await Promise.all([newUser("Ada"), newUser("Ben")]);
	for (const user of [ada, ben]) {
		// Its first chance to go comes only after it has been held.
		await connectSaving(user, { timings: { graceMs: 3500, holdMs: 3000 } });
		await shareHighlight(user, page("old"), "Held", "public");
		await curius(user, { timings: { graceMs: 0, holdMs: 3000 } });
	}
	for (const user of [ada, ben]) {
		await expect
			.poll(() => status(user))
			.toMatchObject({ heldSaves: 1, sync: { waiting: 0 } });
		expect(await writesUpToControl(user)).toEqual([CONTROL]);
	}

	await ada.client.mutation(api.curius.resolveHeld, { send: true });
	await expect
		.poll(() => writes(ada))
		.toEqual([CONTROL, "highlight.saveSnippet Held"]);

	await ben.client.mutation(api.curius.resolveHeld, { send: false });
	expect(await status(ben)).toMatchObject({ heldSaves: 0 });
	expect(await writes(ben)).toEqual([CONTROL]);
	expect((await highlightsOf(ben)).map(({ text }) => text)).toContain("Held");
});

test("15: a copy is deleted only once undo has expired", async ({
	newUser,
	signIn,
}) => {
	const ada = await newUser("Ada");
	await connectSaving(ada);
	await shareHighlight(ada, page("a"), "Made in Gloss", "public");
	await expect.poll(() => writes(ada)).toHaveLength(1);

	const library = await signIn(ada);
	await library.goto("/library");
	const passage = library.getByText("Made in Gloss");
	const remove = async () => {
		await passage.hover();
		await library.getByRole("button", { name: "Highlight actions" }).click();
		await library
			.getByRole("menuitem", { name: "Delete from Gloss and Curius" })
			.click();
		await expect(passage).toHaveCount(0);
	};
	await remove();
	await library.getByRole("button", { name: "Undo" }).click();
	await expect(passage).toBeVisible();

	await remove();
	expect(await writes(ada)).toEqual(["highlight.saveSnippet Made in Gloss"]);
	await expect
		.poll(async () => (await curius(ada)).library[0]?.highlights)
		.toEqual([null]);
	expect(await writes(ada)).toHaveLength(2);
});

test('14: plain "Anyone" stays off Curius until it is switched', async ({
	newUser,
}) => {
	const ada = await newUser("Ada");
	await connectSaving(ada, { timings: { graceMs: 3000 } });
	const create = (text: string, toCurius: boolean) =>
		ada.client.mutation(api.highlights.create, {
			url: page(text),
			text,
			visibility: "public",
			toCurius,
			selector: {
				quote: {
					type: "TextQuoteSelector",
					exact: text,
					prefix: "",
					suffix: "",
				},
			},
		});
	const switchTo = (
		id: Awaited<ReturnType<typeof create>>["_id"],
		on: boolean
	) =>
		ada.client.mutation(api.highlights.update, {
			id,
			visibility: "public",
			toCurius: on,
		});
	await create("plain", false);
	await create("sent", true);
	await switchTo((await create("switched-on", false))._id, true);
	await switchTo((await create("switched-off", true))._id, false);
	expect((await writesUpToControl(ada)).toSorted()).toEqual([
		CONTROL,
		"highlight.saveSnippet sent",
		"highlight.saveSnippet switched-on",
	]);
});

test("many saves in a row go out five at a time", async ({ newUser }) => {
	const ada = await newUser("Ada");
	await connectSaving(ada);
	for (let index = 0; index < 8; index++) {
		await shareHighlight(ada, page(`${index}`), `Line ${index}`, "public");
	}
	await expect
		.poll(async () => (await writes(ada)).length)
		.toBeGreaterThanOrEqual(5);
	// Someone else's save goes out in the meantime, so waiting longer than that
	// shows the rest are being held back.
	const ben = await newUser("Ben");
	await connectSaving(ben);
	await writesUpToControl(ben);
	expect(await writes(ada)).toHaveLength(5);
	expect(await status(ada)).toMatchObject({ sync: { waiting: 3 } });
});

test("sending goes on by itself after the pause", async ({ newUser }) => {
	const ada = await newUser("Ada");
	await connectSaving(ada, { timings: { graceMs: 0, gapMs: 2000 } });
	for (let index = 0; index < 7; index++) {
		await shareHighlight(ada, page(`${index}`), `Line ${index}`, "public");
	}
	await expect.poll(async () => (await writes(ada)).length).toBe(7);
	expect(new Set(await writes(ada)).size).toBe(7);
});

test("when Curius refuses saves, Gloss stops trying and says so", async ({
	newUser,
}) => {
	const ada = await newUser("Ada");
	await connectSaving(ada);
	await curius(ada, { failWritesWith: 403 });
	await shareHighlight(ada, page("a"), "Refused", "public");
	await expect
		.poll(() => status(ada))
		.toMatchObject({ sync: { state: "not_permitted", waiting: 1 } });
	await shareHighlight(ada, page("b"), "Not even tried", "public");

	// Reading still works, and doesn't start the sending again.
	await ada.client.mutation(api.curius.importAgain, {});
	await importFinished(ada);
	expect(await writes(ada)).toEqual(["highlight.saveSnippet Refused"]);
	expect(await status(ada)).toMatchObject({
		sync: { state: "not_permitted", waiting: 2 },
	});
	expect(await highlightsOf(ada)).toHaveLength(2);
});

test("3: a login nobody confirms is forgotten", async ({ newUser }) => {
	const ada = await newUser("Ada");
	await curius(ada, {
		account: curiusAccount(ada),
		timings: { pendingMs: 2000 },
	});
	expect(await beginConnect(ada)).toEqual({ ok: true, reconnected: false });
	expect(await ada.client.query(api.curius.getPending, {})).not.toBeNull();
	await expect
		.poll(() => ada.client.query(api.curius.getPending, {}))
		.toBeNull();
	await expect(
		ada.client.mutation(api.curius.confirmConnect, { visibility: "friends" })
	).rejects.toThrow();
	expect(await status(ada)).toMatchObject({ connected: false });
});

test("8: a login that ended pauses sending until the user logs in again", async ({
	newUser,
}) => {
	const ada = await newUser("Ada");
	await connectSaving(ada, { timings: { graceMs: 0, loginRecheckMs: 500 } });
	await curius(ada, { failWith: 401 });
	await shareHighlight(ada, page("a"), "While logged out", "public");
	await expect
		.poll(() => status(ada))
		.toMatchObject({ sync: { state: "login", waiting: 1 } });
	await shareHighlight(ada, page("b"), "Still saves", "public");
	expect(await highlightsOf(ada)).toHaveLength(2);
	expect(await writes(ada)).toEqual([]);

	await curius(ada, { failWith: null });
	expect(await beginConnect(ada)).toEqual({ ok: true, reconnected: true });
	await expect
		.poll(async () => (await writes(ada)).toSorted())
		.toEqual([
			"highlight.saveSnippet Still saves",
			"highlight.saveSnippet While logged out",
		]);
	expect(await status(ada)).toMatchObject({ sync: { state: "ok" } });
});

test("8: an outage is mentioned only once it has lasted", async ({
	newUser,
}) => {
	const ada = await newUser("Ada");
	await connectSaving(ada, { timings: { graceMs: 0, unreachableMs: 600_000 } });
	await curius(ada, { failWith: 503 });
	await shareHighlight(ada, page("a"), "During the outage", "public");
	await expect
		.poll(async () =>
			(await curius(ada)).requests.some(({ status: code }) => code === 503)
		)
		.toBe(true);
	expect(await status(ada)).toMatchObject({
		sync: { state: "ok", waiting: 1 },
	});
	await curius(ada, { timings: { graceMs: 0, unreachableMs: 1 } });
	await expect
		.poll(() => status(ada))
		.toMatchObject({ sync: { state: "unreachable", waiting: 1 } });
});

test("9: the login decides the account, which one Gloss user can have", async ({
	newUser,
}) => {
	const [ada, mallory] = await Promise.all([
		newUser("Ada"),
		newUser("Mallory"),
	]);
	await connectSaving(ada);
	await shareHighlight(ada, page("a"), "For friends", "friends");

	await curius(mallory, { account: curiusAccount(ada) });
	expect(await beginConnect(mallory)).toEqual({ error: "taken" });
	expect(await mallory.client.query(api.curius.getPending, {})).toBeNull();
	expect(await status(mallory)).toMatchObject({ connected: false });
	expect(
		await mallory.client.query(api.highlights.getByUrl, { url: page("a") })
	).toEqual([]);
	expect(await status(ada)).toMatchObject({
		connected: true,
		handle: curiusAccount(ada).handle,
	});

	// Another account always has to be confirmed first.
	await curius(ada, {
		account: { id: "someone-else", name: "Someone", handle: "someone" },
	});
	expect(await beginConnect(ada)).toEqual({ ok: true, reconnected: false });
	expect(await status(ada)).toMatchObject({
		handle: curiusAccount(ada).handle,
	});
	await ada.client.mutation(api.curius.cancelConnect, {});
	expect(await ada.client.query(api.curius.getPending, {})).toBeNull();
});

test("12: people are matched only when verified and visible", async ({
	newUser,
}) => {
	const [ada, open, hidden, stranger] = await Promise.all([
		newUser("Ada"),
		newUser("Open"),
		newUser("Hidden"),
		newUser("Stranger"),
	]);
	await Promise.all([connectCurius(open), connectCurius(hidden)]);
	await hidden.client.mutation(api.users.updateSettings, {
		profileVisibility: "private",
	});
	await curius(stranger, { account: curiusAccount(stranger) });
	expect(await beginConnect(stranger)).toMatchObject({ ok: true });

	await connectCurius(ada, {
		following: [open, hidden, stranger].map(curiusAccount),
	});
	await expect
		.poll(async () =>
			(await ada.client.query(api.curius.following, {}))?.people.map(
				({ id, glossUser }) => [id, glossUser?.username ?? null]
			)
		)
		.toEqual([
			[curiusAccount(open).id, open.username],
			[curiusAccount(hidden).id, null],
			[curiusAccount(stranger).id, null],
		]);
	expect(await ada.client.query(api.friendships.listFriends, {})).toEqual([]);
	const profile = await ada.client.query(api.users.getByUsername, {
		username: open.username,
	});
	expect(profile?.relationship).toBe("none");
});

test("two friends who share a name are not taken for one person", async ({
	newUser,
	signIn,
}) => {
	const [ada, bob] = await Promise.all([newUser("Ada"), newUser("Bob")]);
	await befriend(ada, bob);
	await shareHighlight(bob, page("a"), "Said by Bob on Gloss", "friends");
	await connectCurius(ada, {
		friendHighlights: [
			{
				url: page("a"),
				text: "Said by Bob on Gloss",
				// Same name and same words, but not known to be the same person.
				author: { id: "another-bob", name: bob.name, handle: "bob" },
			},
		],
	});
	await expect
		.poll(
			async () =>
				(await ada.client.query(api.curius.friendFeed, {})).items.length
		)
		.toBe(1);
	const home = await signIn(ada);
	await home.goto("/");
	await expect(home.getByText("Said by Bob on Gloss")).toHaveCount(2);
	expect(await userId(bob)).toBeTruthy();
});

test("a friend with a verified Curius account is one person", async ({
	newUser,
	signIn,
}) => {
	const [ada, bob] = await Promise.all([newUser("Ada"), newUser("Bob")]);
	await befriend(ada, bob);
	await connectCurius(bob);
	await addHighlight(bob, page("a"), "Said by Bob in both places", "friends");
	const onCurius = curiusAccount(bob);
	await connectCurius(ada, {
		following: [onCurius],
		friendHighlights: [
			{
				url: page("a"),
				text: "Said by Bob in both places",
				author: onCurius,
			},
			{ url: page("b"), text: "Only on Curius", author: onCurius },
		],
	});
	const home = await signIn(ada);
	await home.goto("/");
	await expect(home.getByText("Only on Curius")).toBeVisible();
	await expect(home.getByText("Said by Bob in both places")).toHaveCount(1);
	await expect(home.getByText(onCurius.name)).toHaveCount(0);
	for (const link of await home.getByRole("link", { name: bob.name }).all()) {
		await expect(link).toHaveAttribute("href", `/u/${bob.username}`);
	}
});
