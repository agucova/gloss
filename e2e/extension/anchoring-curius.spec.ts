/** Saving to Curius as well, as someone sees it on the page they read. */

import type { TestUser } from "../fixtures/backend";

import { api } from "../../convex/_generated/api";
import { CONVEX_SITE_URL } from "../fixtures/backend";
import { articleUrl, expect, signIn, test } from "../fixtures/extension";
import {
	createHighlight,
	expectHighlights,
	openArticle,
	openHighlight,
	selectText,
	waitForGloss,
} from "../fixtures/highlights";

const PASSAGE = "Knowledge workers often";
const OTHER_PASSAGE = "A third paragraph";

interface FakeState {
	writes: { procedure: string; input: Record<string, unknown> }[];
}

/** Set up, and read back, the server's stand-in for this user's Curius. */
async function fakeCurius(
	user: TestUser,
	settings: Record<string, unknown> = {}
): Promise<FakeState> {
	const response = await fetch(`${CONVEX_SITE_URL}/api/_dev/curius`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ email: user.email, ...settings }),
	});
	if (!response.ok) throw new Error(await response.text());
	return (await response.json()) as FakeState;
}

/** Connect to Curius and agree to send new saves there. */
async function connect(user: TestUser, graceMs: number): Promise<void> {
	await fakeCurius(user, {
		savingToCurius: true,
		timings: { graceMs, loginRecheckMs: 500 },
		account: {
			id: `fake-${user.username}`,
			name: user.name,
			handle: user.username,
		},
		library: [],
	});
	const result = await user.client.action(api.curius.beginConnect, {
		session: {
			name: "__Secure-better-auth.session_token",
			value: `fake-${user.username}`,
		},
	});
	expect(result).toMatchObject({ ok: true });
	await user.client.mutation(api.curius.confirmConnect, {
		visibility: "friends",
		sendNewSaves: true,
	});
}

const procedures = async (user: TestUser) =>
	(await fakeCurius(user)).writes.map(({ procedure }) => procedure);

test("a highlight goes to Curius, and can be taken back", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await connect(ada, 500);
	await signIn(context, ada);
	await openArticle(page, articleUrl());
	await selectText(page, PASSAGE);
	const toolbar = page.getByRole("toolbar", { name: "Gloss" });
	await expect(toolbar.locator("option:checked")).toHaveText(
		"Friends and Curius"
	);
	await toolbar.getByRole("button", { name: "Highlight" }).click();
	await expectHighlights(page, [PASSAGE]);

	const status = page.getByRole("status");
	await expect(status).toContainText(
		"Saved. It's going to your Curius too, where anyone can see it."
	);
	await expect.poll(() => procedures(ada)).toContain("highlight.saveSnippet");

	await page.reload();
	await waitForGloss(page);
	const panel = await openHighlight(page, PASSAGE);
	await expect(panel).toContainText("Also on Curius");
	const audience = panel.getByRole("combobox");
	await expect(audience).toHaveValue("friends-curius");

	// Anyone may read it in Gloss without it having to be on Curius.
	await audience.selectOption("Anyone");
	await expect(panel).toContainText("This is still on Curius.");
	await audience.selectOption("Anyone, and on Curius");
	await expect(panel).toContainText("Also on Curius");

	await audience.selectOption("Only me");
	await expect(panel).toContainText("This is still on Curius.");
	await panel.getByRole("button", { name: "Remove it there" }).click();
	await expect(panel).toContainText("Removing it from Curius");
	await expect.poll(() => procedures(ada)).toContain("highlight.delete");
	await expectHighlights(page, [PASSAGE]);

	await expect(status).toContainText("Its page is still on Curius.");
	await status.getByRole("button", { name: "Dismiss" }).click();

	// The announcement appears once, ever.
	await panel.getByRole("button", { name: "Close" }).click();
	await createHighlight(page, OTHER_PASSAGE);
	await page.waitForTimeout(1000);
	await expect(status).toBeEmpty();
});

test("one highlight can be kept off Curius before it is made", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await connect(ada, 0);
	await signIn(context, ada);
	await openArticle(page, articleUrl());
	await selectText(page, PASSAGE);
	const toolbar = page.getByRole("toolbar", { name: "Gloss" });
	await toolbar.getByRole("combobox").selectOption("Gloss friends");
	await toolbar.getByRole("button", { name: "Highlight" }).click();
	await expectHighlights(page, [PASSAGE]);
	await createHighlight(page, OTHER_PASSAGE);
	await expect.poll(() => procedures(ada)).toContain("highlight.saveSnippet");
	const { writes } = await fakeCurius(ada);
	expect(JSON.stringify(writes)).toContain(OTHER_PASSAGE);
	expect(JSON.stringify(writes)).not.toContain(PASSAGE);
});

test("turning it off from the first save keeps that save away", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await connect(ada, 6000);
	await signIn(context, ada);
	await openArticle(page, articleUrl());
	await createHighlight(page, PASSAGE);
	await page.getByRole("button", { name: "Turn off" }).click();
	await expect
		.poll(async () => {
			const settings = await ada.client.query(api.users.getSettings, {});
			return settings?.sendNewSaves;
		})
		.toBe(false);

	const panel = await openHighlight(page, PASSAGE);
	await expect(panel.getByRole("combobox")).toHaveValue("friends");
	await expect(panel.locator("option")).toHaveText([
		"Only me",
		"Gloss friends",
		"Anyone",
	]);
	await page.waitForTimeout(7000);
	expect(await procedures(ada)).toEqual([]);
});

test("deleting covers the copy on Curius, and says so", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await connect(ada, 200);
	await signIn(context, ada);
	await openArticle(page, articleUrl());
	await createHighlight(page, PASSAGE);
	await expect.poll(() => procedures(ada)).toContain("highlight.saveSnippet");
	await page.reload();
	await waitForGloss(page);
	const panel = await openHighlight(page, PASSAGE);
	await expect(panel).toContainText("Also on Curius");
	await panel.getByRole("button", { name: "Delete highlight" }).click();
	await panel
		.getByRole("button", { name: "Confirm: Delete from Gloss and Curius" })
		.click();
	await expectHighlights(page, []);
	await expect.poll(() => procedures(ada)).toContain("highlight.delete");

	// Curius had saved the page too, and that needs a word of its own.
	const status = page.getByRole("status");
	await expect(status).toContainText("Its page is still on Curius.");
	await status.getByRole("button", { name: "Remove it there" }).click();
	await expect(status).toContainText("Removing it from Curius.");
	await expect
		.poll(async () => (await procedures(ada)).at(-1), { timeout: 20_000 })
		.toBe("bookmark.delete");
});

test("someone who stopped sending can still take a copy back", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await connect(ada, 200);
	await signIn(context, ada);
	await openArticle(page, articleUrl());
	await createHighlight(page, PASSAGE);
	await expect.poll(() => procedures(ada)).toContain("highlight.saveSnippet");
	await ada.client.mutation(api.curius.setSendNewSaves, { on: false });
	await fakeCurius(ada, { failWith: 401 });

	await page.reload();
	await waitForGloss(page);
	const panel = await openHighlight(page, PASSAGE);
	const audience = panel.getByRole("combobox");
	await audience.selectOption("Only me");
	await expect(panel).toContainText("This is still on Curius.");
	await panel.getByRole("button", { name: "Remove it there" }).click();
	await expect(panel).toContainText(/Removing it from|Still public on Curius/);
	await expect
		.poll(
			async () => {
				const settings = await ada.client.query(api.users.getSettings, {});
				return settings?.curiusSync;
			},
			{ timeout: 30_000 }
		)
		.toBe("login");
	await page.reload();
	await waitForGloss(page);
	await expect(await openHighlight(page, PASSAGE)).toContainText(
		"Still public on Curius. Log in and we'll remove it."
	);
	await page.getByRole("button", { name: "Delete highlight" }).click();
	const confirm = page.getByRole("button", {
		name: "Confirm: Delete from Gloss and Curius",
	});
	// The whole question fits in the panel.
	const box = (await confirm.boundingBox())!;
	const outer = (await panel.boundingBox())!;
	expect(box.x + box.width).toBeLessThan(outer.x + outer.width);
	await confirm.click();
	await expectHighlights(page, []);
});

test("Curius is never mentioned to someone who has not agreed", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await fakeCurius(ada, { savingToCurius: true });
	await signIn(context, ada);
	await openArticle(page, articleUrl());
	await createHighlight(page, PASSAGE);
	const panel = await openHighlight(page, PASSAGE);
	await expect(panel.locator("option")).toHaveCount(3);
	await expect(page.locator("#gloss-container")).not.toContainText("Curius");
	expect(await procedures(ada)).toEqual([]);
});
