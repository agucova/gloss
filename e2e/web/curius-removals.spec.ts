/**
 * Leaving Curius or Gloss while something removed is still public on Curius.
 * Gloss loses the means to remove it, so both dialogs have to say so.
 */

import type { TestUser } from "../fixtures/backend";

import { api } from "../../convex/_generated/api";
import { connectCurius, curius } from "../fixtures/curius";
import { addBookmark, addHighlight } from "../fixtures/data";
import { expect, test } from "../fixtures/web";

async function removing(user: TestUser) {
	const status = await user.client.query(api.curius.getConnectionStatus, {});
	return status.connected ? status.sync.removing : 0;
}

/** Send highlights to Curius, then remove them while it refuses changes. */
async function strandRemovals(user: TestUser, texts: string[]) {
	await connectCurius(user, {
		savingToCurius: true,
		sendNewSaves: true,
		timings: { graceMs: 0 },
	});
	const ids = [];
	for (const text of texts) {
		const saved = await addHighlight(
			user,
			`https://example.com/${encodeURIComponent(text)}`,
			text,
			"friends",
			true
		);
		ids.push(saved._id);
	}
	await expect
		.poll(async () => (await curius(user)).library.length)
		.toBe(texts.length);
	await expect
		.poll(async () => {
			const status = await user.client.query(
				api.curius.getConnectionStatus,
				{}
			);
			return status.connected ? status.sync.waiting : -1;
		})
		.toBe(0);
	await curius(user, { failWritesWith: 503 });
	for (const highlightId of ids) {
		await user.client.mutation(api.curius.removeCopy, { highlightId });
	}
	await expect.poll(() => removing(user)).toBe(texts.length);
}

test("disconnecting and deleting the account warn about waiting removals", async ({
	newUser,
	signIn,
}) => {
	const ada = await newUser("Ada");
	await strandRemovals(ada, ["First line", "Second line"]);
	const page = await signIn(ada);
	await page.goto("/settings");
	const dialog = page.getByRole("alertdialog");
	const status = page.getByRole("region", { name: "Curius" });
	await expect(status.getByText(/Connected as/)).not.toContainText(
		"Up to date"
	);

	await page.getByRole("button", { name: "Disconnect" }).click();
	await expect(dialog).toHaveAccessibleDescription(
		/2 things you removed are still public on Curius\. If you disconnect, Gloss can't remove them\. You can delete them there\./
	);
	// They aren't saves waiting to be sent.
	await expect(dialog).not.toContainText("won't be sent");
	await dialog.getByRole("button", { name: "Cancel" }).click();
	await expect(dialog).toHaveCount(0);

	await page.getByRole("button", { name: "Delete account" }).click();
	await expect(dialog).toHaveAccessibleDescription(
		/2 things you removed are still public on Curius\. If you delete your account, Gloss can't remove them\. You can delete them there\./
	);
});

test("the warning counts one thing, and is absent without any", async ({
	newUser,
	signIn,
}) => {
	const [ada, ben] = await Promise.all([newUser("Ada"), newUser("Ben")]);
	await Promise.all([strandRemovals(ada, ["Only line"]), connectCurius(ben)]);

	const adaPage = await signIn(ada);
	await adaPage.goto("/settings");
	await adaPage.getByRole("button", { name: "Disconnect" }).click();
	await expect(adaPage.getByRole("alertdialog")).toContainText(
		"1 thing you removed is still public on Curius. If you disconnect, Gloss can't remove it. You can delete it there."
	);

	const benPage = await signIn(ben);
	await benPage.goto("/settings");
	for (const name of ["Disconnect", "Delete account"]) {
		await benPage.getByRole("button", { name }).click();
		const dialog = benPage.getByRole("alertdialog");
		await expect(dialog).toBeVisible();
		await expect(dialog).not.toContainText("still public");
		await dialog.getByRole("button", { name: "Cancel" }).click();
		await expect(dialog).toHaveCount(0);
	}
});

test("15: with sending turned off, the library still tells what stays on Curius", async ({
	newUser,
	signIn,
}) => {
	const ada = await newUser("Ada");
	await connectCurius(ada, {
		savingToCurius: true,
		sendNewSaves: true,
		timings: { graceMs: 0 },
	});
	const url = "https://example.com/both";
	await addBookmark(ada, { url, title: "Sent page", toCurius: true });
	await addHighlight(ada, url, "Sent line", "friends", true);
	const onCurius = async () => (await curius(ada)).library;
	await expect
		.poll(async () => (await onCurius())[0]?.highlights)
		.toEqual(["Sent line"]);
	await ada.client.mutation(api.curius.setSendNewSaves, { on: false });

	const page = await signIn(ada);
	await page.goto("/library");
	const row = page.getByRole("article");
	await row.hover();
	await row.getByRole("button", { name: "More", exact: true }).click();
	await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
	// Known only once undo has expired and the server has looked.
	await expect(
		page.getByText(
			"Deleted from Gloss. It's still on Curius, with your highlights."
		)
	).toBeVisible({ timeout: 15_000 });

	await row.hover();
	await row.getByRole("button", { name: "Highlight actions" }).click();
	await page
		.getByRole("menuitem", { name: "Delete from Gloss and Curius" })
		.click();
	await expect(
		page.getByText("Deleted from Gloss. Removing it from Curius.")
	).toBeVisible();
	await expect
		.poll(async () => (await onCurius())[0]?.highlights)
		.toEqual([null]);
});

/** What Settings and the library say while removals can't go through. */
const STUCK = {
	"is unreachable": {
		failWith: 503,
		settings:
			"2 things you removed are still public on Curius. We'll remove them as soon as we can.",
		library: "Still public on Curius. We'll remove it as soon as we can.",
	},
	"has changed": {
		failWith: 400,
		settings:
			"2 things you removed are still public on Curius, and Gloss can't remove them until it's updated. You can delete them there.",
		library: "Still public on Curius. We'll remove it as soon as we can.",
	},
	"has ended the login": {
		failWith: 401,
		settings:
			"2 things you removed are still public on Curius. Log in and we'll remove them.",
		library: "Still public on Curius. Log in and we'll remove it.",
	},
};
for (const [name, { failWith, ...says }] of Object.entries(STUCK)) {
	test(`20: waiting removals are explained when Curius ${name}`, async ({
		newUser,
		signIn,
	}) => {
		const ada = await newUser("Ada");
		await strandRemovals(ada, ["First line", "Second line"]);
		await curius(ada, {
			failWith,
			timings: {
				graceMs: 0,
				unreachableMs: 1,
				changedMs: 1,
				loginRecheckMs: 1,
			},
		});
		// Each import tries again now, rather than after the usual wait.
		const state = async () => {
			const status = await ada.client.query(api.curius.getConnectionStatus, {});
			return status.connected ? status.sync.state : null;
		};
		await expect
			.poll(
				async () => {
					await ada.client
						.mutation(api.curius.importAgain, {})
						.catch(() => undefined);
					return state();
				},
				{ timeout: 30_000 }
			)
			.toBe({ 503: "unreachable", 400: "changed", 401: "login" }[failWith]);

		const page = await signIn(ada);
		await page.goto("/settings");
		const section = page.getByRole("region", { name: "Curius" });
		await expect(section.getByText(says.settings)).toBeVisible();
		await expect(section).not.toContainText("Up to date");
		await expect(section).not.toContainText("safe in Gloss");
		await expect(section.getByRole("link")).toHaveText(
			{ 503: [], 400: ["Open Curius"], 401: ["Log in to Curius"] }[failWith] ??
				[]
		);

		await page.goto("/library");
		await expect(page.getByText(says.library)).toHaveCount(2);
	});
}

test("15: deleting a page with its highlights takes those off Curius, then offers the page", async ({
	newUser,
	signIn,
}) => {
	const ada = await newUser("Ada");
	await connectCurius(ada, {
		savingToCurius: true,
		sendNewSaves: true,
		timings: { graceMs: 0 },
	});
	const url = "https://example.com/all";
	await addBookmark(ada, { url, title: "Sent page", toCurius: true });
	await addHighlight(ada, url, "Sent line", "friends", true);
	const onCurius = async () => (await curius(ada)).library;
	await expect
		.poll(async () => (await onCurius())[0]?.highlights)
		.toEqual(["Sent line"]);

	const page = await signIn(ada);
	await page.goto("/library");
	const row = page.getByRole("article");
	await row.hover();
	await row.getByRole("button", { name: "More", exact: true }).click();
	await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
	await page
		.getByRole("button", { name: "Delete it from Gloss and Curius" })
		.click();
	await expect(row).toHaveCount(0);
	await expect(
		page.getByText(
			"Deleted the page and its highlight. Removing it from Curius."
		)
	).toBeVisible();
	await page.mouse.move(0, 0);

	const removePage = page.getByRole("button", { name: "Remove it there" });
	await expect(removePage).toBeVisible({ timeout: 15_000 });
	await expect
		.poll(async () => (await onCurius())[0]?.highlights)
		.toEqual([null]);
	await removePage.click();
	await expect.poll(onCurius).toEqual([]);
});
