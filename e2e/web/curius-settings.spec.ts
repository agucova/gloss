/**
 * What Settings and Friends say about Curius: what an import left behind,
 * removing one, pauses, waiting saves, and the people followed there.
 */

import type { Page } from "@playwright/test";

import type { TestUser } from "../fixtures/backend";

import { api } from "../../convex/_generated/api";
import {
	beginConnect,
	connectCurius,
	curius,
	curiusAccount,
	type CuriusSetup,
} from "../fixtures/curius";
import { addHighlight, befriend, highlightsOn } from "../fixtures/data";
import { expect, test } from "../fixtures/web";

const at = (path: string) => `https://example.com/${path}`;
const status = (user: TestUser) =>
	user.client.query(api.curius.getConnectionStatus, {});
const section = (page: Page) => page.getByRole("region", { name: "Curius" });

async function openSettings(page: Page) {
	await page.goto("/settings#curius");
	await expect(section(page).getByText("Connected as")).toBeVisible();
	return section(page);
}

async function savedPages(user: TestUser): Promise<string[]> {
	const { page } = await user.client.query(api.bookmarks.list, {
		paginationOpts: { numItems: 100, cursor: null },
	});
	return page.map(({ title }) => title ?? "").toSorted();
}

async function commentOn(user: TestUser, path: string) {
	const [highlight] = await highlightsOn(user, at(path));
	if (!highlight) throw new Error(`No highlight on ${path}`);
	const [comment] = await user.client.query(api.comments.getForHighlight, {
		highlightId: highlight._id,
	});
	if (!comment) throw new Error(`No comment on ${path}`);
	return comment;
}

test("what an import left behind is listed with the reason for each", async ({
	newUser,
	signIn,
}) => {
	const ada = await newUser("Ada");
	await ada.client.mutation(api.bookmarks.create, {
		url: at("shared"),
		title: "Shared",
		visibility: "public",
	});
	await connectCurius(ada, {
		savingToCurius: false,
		visibility: "private",
		library: [
			{ url: "not a web address", title: "Broken" },
			{ url: at("empty"), title: "Empty", highlights: ["   "] },
			{ url: at("theirs"), highlights: ["Theirs"], commented: [0] },
			{ url: at("tagged"), title: "Tagged", tags: ["fine", ""] },
			{ url: at("shared"), title: "Shared", tags: ["kept back"] },
		],
	});
	const page = await signIn(ada);
	const curiusSection = await openSettings(page);
	await expect(
		curiusSection.getByText(/Your library is here, except/)
	).toBeVisible();
	const open = curiusSection.getByRole("button", {
		name: "See what's missing",
	});
	// By keyboard, since Safari doesn't focus a button that is clicked.
	await open.press("Enter");
	const dialog = page.getByRole("dialog");
	for (const [address, reason] of [
		["not a web address", "We couldn't read its address"],
		["/empty", "The highlight was empty"],
		["/theirs", "It has someone else's comment, or one we couldn't read"],
		["/tagged", "We couldn't read one of its tags"],
		["/shared", "More people can see this in Gloss than you chose"],
	] as const) {
		await expect(
			dialog
				.getByRole("listitem")
				.filter({ hasText: address })
				.filter({ hasText: reason })
		).toHaveCount(1);
	}
	await page.setViewportSize({ width: 360, height: 760 });
	expect(
		await dialog.evaluate(
			(element) => element.scrollWidth <= element.clientWidth
		)
	).toBe(true);
	await page.keyboard.press("Escape");
	await expect(dialog).toHaveCount(0);
	await expect(open).toBeFocused();
});

test("removing an import takes exactly what the dialog says", async ({
	newUser,
	signIn,
}) => {
	const [ada, ben] = await Promise.all([newUser("Ada"), newUser("Ben")]);
	await befriend(ada, ben);
	await ada.client.mutation(api.bookmarks.create, {
		url: at("own"),
		title: "Saved in Gloss",
	});
	const withComment = (path: string) => ({
		url: at(path),
		title: path,
		highlights: [`Line ${path}`],
		comments: [{ on: 0, text: `Thought on ${path}` }],
	});
	const library = [
		withComment("untouched"),
		withComment("edited"),
		withComment("answered"),
		{ url: at("plain"), title: "plain", highlights: ["One", "Two"] },
		{ url: at("page only"), title: "page only", tags: ["essays"] },
	];
	await connectCurius(ada, { savingToCurius: false, library });

	const edited = await commentOn(ada, "edited");
	await ada.client.mutation(api.comments.update, {
		id: edited._id,
		content: "Edited in Gloss",
	});
	const answered = await commentOn(ben, "answered");
	await ben.client.mutation(api.comments.create, {
		highlightId: answered.highlightId,
		parentId: answered._id,
		content: "Ben's answer",
	});

	const countHighlights = async () =>
		(
			await ada.client.query(api.highlights.listMine, {
				paginationOpts: { numItems: 100, cursor: null },
			})
		).page.length;
	const before = {
		pages: (await savedPages(ada)).length,
		highlights: await countHighlights(),
	};

	const page = await signIn(ada);
	const curiusSection = await openSettings(page);
	const remove = curiusSection.getByRole("button", {
		name: "Remove everything imported",
	});
	await remove.click();
	const dialog = page.getByRole("alertdialog", {
		name: "Remove everything imported?",
	});
	await expect(dialog).toContainText(
		"This removes 3 pages and 3 highlights from Gloss, and any comments that came with them."
	);
	await dialog.getByRole("button", { name: "Cancel" }).click();
	expect(await savedPages(ada)).toHaveLength(before.pages);

	await remove.click();
	await dialog.getByRole("button", { name: "Remove", exact: true }).click();
	await expect(remove).toHaveCount(0);
	await expect
		.poll(() => status(ada))
		.toMatchObject({
			undoing: false,
			importedCounts: { pages: 0, highlights: 0 },
		});
	expect(await savedPages(ada)).toEqual([
		"Saved in Gloss",
		"answered",
		"edited",
	]);
	expect(await countHighlights()).toBe(before.highlights - 3);
	expect((await commentOn(ada, "edited")).content).toBe("Edited in Gloss");
	expect((await commentOn(ben, "answered")).content).toBe(
		"Thought on answered"
	);
	const state = await curius(ada);
	expect(state.writes).toEqual([]);
	expect(state.library).toHaveLength(library.length);
});

/** Bring about each pause, and what Settings says during it. */
const PAUSES: Record<
	string,
	{ setup: CuriusSetup; cause: (user: TestUser) => unknown; says: string }
> = {
	"an ended login": {
		setup: { timings: { loginRecheckMs: 500 } },
		cause: async (user) => {
			await curius(user, { failWith: 401 });
			await user.client.mutation(api.curius.importAgain, {});
		},
		says: "Syncing to Curius is paused. Your saves are safe in Gloss.",
	},
	"answers Gloss can't read": {
		setup: { timings: { changedMs: 1 } },
		cause: async (user) => {
			await curius(user, { failWith: 400 });
			for (let attempt = 0; attempt < 3; attempt++) {
				await user.client.mutation(api.curius.importAgain, {});
				await expect
					.poll(() => status(user))
					.toMatchObject({ lastImportStatus: "failed" });
			}
		},
		says: "Syncing to Curius is paused until Gloss is updated.",
	},
	"refused saves": {
		setup: { savingToCurius: true, timings: { graceMs: 0 } },
		cause: async (user) => {
			await curius(user, { failWritesWith: 403 });
			await addHighlight(user, at("refused"), "Refused", "public", true);
		},
		says: "Curius isn't accepting saves from Gloss right now.",
	},
};
for (const [name, { setup, cause, says }] of Object.entries(PAUSES)) {
	test(`8: Settings explains ${name}`, async ({ newUser, signIn }) => {
		const ada = await newUser("Ada");
		await connectCurius(ada, {
			savingToCurius: false,
			sendNewSaves: true,
			...setup,
		});
		const curiusSection = await openSettings(await signIn(ada));
		await expect(curiusSection.getByText(says)).toHaveCount(0);
		await cause(ada);
		await expect(curiusSection.getByText(says)).toBeVisible();
		await expect(curiusSection.getByText(/Up to date/)).toHaveCount(0);
	});
}

test("8: logging in again clears the pause without a reload", async ({
	newUser,
	signIn,
}) => {
	const ada = await newUser("Ada");
	await connectCurius(ada, {
		savingToCurius: false,
		timings: { loginRecheckMs: 500 },
	});
	await curius(ada, { failWith: 401 });
	await ada.client.mutation(api.curius.importAgain, {});
	const curiusSection = await openSettings(await signIn(ada));
	await expect(
		curiusSection.getByRole("link", { name: "Log in to Curius" })
	).toHaveAttribute("href", "/connect/curius");
	const importAgain = curiusSection.getByRole("button", {
		name: "Import again",
	});
	await expect(importAgain).toBeDisabled();

	await curius(ada, { failWith: null });
	expect(await beginConnect(ada)).toEqual({ ok: true, reconnected: true });
	await expect(
		curiusSection.getByText(/Syncing to Curius is paused/)
	).toHaveCount(0);
	await expect(importAgain).toBeEnabled();
});

test("saving is switched in Settings, and disconnecting warns about waiting saves", async ({
	newUser,
	signIn,
}) => {
	const ada = await newUser("Ada");
	await connectCurius(ada, {
		savingToCurius: true,
		sendNewSaves: true,
		timings: { graceMs: 600_000 },
	});
	const page = await signIn(ada);
	const curiusSection = await openSettings(page);
	const toggle = curiusSection.getByLabel("New saves also go to Curius");
	for (const on of [false, true]) {
		await toggle.click();
		await expect(toggle).toBeChecked({ checked: on });
		await expect.poll(() => status(ada)).toMatchObject({ sendNewSaves: on });
	}
	await addHighlight(ada, at("waiting"), "Waiting", "public", true);
	await curiusSection.getByRole("button", { name: "Disconnect" }).click();
	const dialog = page.getByRole("alertdialog");
	await expect(dialog).toContainText(
		"This deletes Gloss's access to your Curius account."
	);
	await expect(dialog).toContainText(
		"1 save that hasn't reached Curius won't be sent."
	);
	await dialog.getByRole("button", { name: "Cancel" }).click();
	expect(await status(ada)).toMatchObject({ connected: true });
});

for (const [choice, sent] of [
	["Send it", true],
	["Leave it in Gloss", false],
] as const) {
	test(`17: "${choice}" settles a save that was held too long`, async ({
		newUser,
		signIn,
	}) => {
		const ada = await newUser("Ada");
		await connectCurius(ada, {
			savingToCurius: true,
			sendNewSaves: true,
			timings: { graceMs: 600_000, holdMs: 10_000 },
		});
		await addHighlight(ada, at("held"), "Held", "public", true);
		await expect
			.poll(() => status(ada), { timeout: 20_000 })
			.toMatchObject({ heldSaves: 1 });
		const curiusSection = await openSettings(await signIn(ada));
		const notice = curiusSection.getByText(
			"1 older save didn't make it to Curius."
		);
		await expect(notice).toBeVisible();
		await curiusSection.getByRole("button", { name: choice }).click();
		await expect(notice).toHaveCount(0);
		await expect
			.poll(() => status(ada))
			.toMatchObject({ heldSaves: 0, sync: { waiting: 0 } });
		expect((await curius(ada)).writes).toHaveLength(sent ? 1 : 0);
	});
}

test("Friends lists who you follow on Curius without revealing private people", async ({
	newUser,
	signIn,
}) => {
	const [ada, open, hidden, unlinked] = await Promise.all([
		newUser("Ada"),
		newUser("Open"),
		newUser("Hidden"),
		newUser("Unlinked"),
	]);
	await Promise.all([
		connectCurius(open, { savingToCurius: false }),
		connectCurius(hidden, { savingToCurius: false }),
	]);
	await hidden.client.mutation(api.users.updateSettings, {
		profileVisibility: "private",
	});
	const nobody = { id: "nobody", name: `Zed ${ada.username}`, handle: "zed" };
	const asFollowed = (user: TestUser) => ({
		...curiusAccount(user),
		name: user.name,
	});
	await connectCurius(ada, {
		savingToCurius: false,
		following: [
			{ id: "unlinked", name: unlinked.name, handle: "unlinked" },
			asFollowed(hidden),
			asFollowed(open),
			nobody,
		],
	});

	const page = await signIn(ada);
	await page.goto("/friends");
	const people = section(page);
	await expect(people.getByRole("listitem").first()).toContainText(
		`@${open.username} on Gloss`
	);
	await expect(
		people.getByText(`@${curiusAccount(hidden).handle} on Curius`)
	).toBeVisible();

	// Someone private gets the same answer as someone who isn't there.
	const dialog = page.getByRole("dialog");
	for (const { name } of [nobody, hidden]) {
		await people
			.getByRole("button", { name: `Find on Gloss: ${name}` })
			.click();
		await expect(dialog).toContainText(`We couldn't find ${name} by name.`);
		await page.keyboard.press("Escape");
		await expect(dialog).toHaveCount(0);
	}

	// Recognizing someone asks them, and nothing more.
	await people
		.getByRole("button", { name: `Find on Gloss: ${unlinked.name}` })
		.click();
	await dialog
		.getByRole("button", { name: `Add friend: ${unlinked.name}` })
		.click();
	await expect(people.getByText(unlinked.name)).toHaveCount(0);
	await expect
		.poll(() => ada.client.query(api.curius.personLinks, {}))
		.toMatchObject([{ curiusPersonId: "unlinked" }]);
	expect(await ada.client.query(api.friendships.listFriends, {})).toEqual([]);
});
