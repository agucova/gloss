import type { BrowserContext } from "@playwright/test";

import { api } from "../../convex/_generated/api";
import { CONVEX_URL, WEB_URL } from "../fixtures/backend";
import { addHighlight, befriend, highlightsOn } from "../fixtures/data";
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

test("a highlight is saved exactly and survives a reload", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await signIn(context, ada);
	const url = articleUrl();
	await openArticle(page, url);
	await createHighlight(page, PASSAGE);

	await expect
		.poll(async () => {
			const saved = await highlightsOn(ada, url);
			return saved.map(({ text, visibility }) => ({ text, visibility }));
		})
		.toEqual([{ text: PASSAGE, visibility: "friends" }]);

	await page.reload();
	await waitForGloss(page);
	await expectHighlights(page, [PASSAGE]);
});

test("new highlights use the audience chosen in settings", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await ada.client.mutation(api.users.updateSettings, {
		highlightsVisibility: "private",
	});
	await signIn(context, ada);
	const url = articleUrl();
	await openArticle(page, url);
	await createHighlight(page, PASSAGE);
	await expect
		.poll(async () => {
			const saved = await highlightsOn(ada, url);
			return saved.map((highlight) => highlight.visibility);
		})
		.toEqual(["private"]);
});

test("clicking away dismisses the popover without saving", async ({
	context,
	page,
	newUser,
}) => {
	await signIn(context, await newUser("Ada"));
	await openArticle(page, articleUrl());
	await selectText(page, PASSAGE);
	const button = page.getByRole("button", { name: "Highlight", exact: true });
	await expect(button).toBeVisible();
	await page.getByRole("heading", { level: 1 }).click();
	await expect(button).toHaveCount(0);
	await expectHighlights(page, []);
});

test("a deleted note stays deleted", async ({ context, page, newUser }) => {
	const ada = await newUser("Ada");
	await signIn(context, ada);
	const url = articleUrl();
	const highlight = await addHighlight(ada, url, PASSAGE, "private");
	await openArticle(page, url);

	const panel = await openHighlight(page, PASSAGE);
	await panel.getByRole("textbox").fill("Worth remembering");
	await panel.getByRole("textbox").press("ControlOrMeta+Enter");
	const note = panel.getByText("Worth remembering");
	await expect(note).toBeVisible();

	await note.hover();
	await panel.getByRole("button", { name: "Delete comment" }).click();
	await expect(note).toHaveCount(0);
	expect(
		await ada.client.query(api.comments.getForHighlight, {
			highlightId: highlight._id,
		})
	).toEqual([]);
});

/** Collect what the browser sends to Gloss's server from now on. */
function recordSent(context: BrowserContext): string[] {
	const sent: string[] = [];
	context.on("request", (request) => {
		const body = request.postData();
		if (body && request.url().startsWith(CONVEX_URL)) sent.push(body);
	});
	return sent;
}
const isLookup = (body: string) => body.includes("urlHashPrefix");

test("reading a page tells Gloss only the first characters of its hash", async ({
	context,
	page,
	newUser,
}) => {
	const [ada, ben] = await Promise.all([newUser("Ada"), newUser("Ben")]);
	await befriend(ada, ben);
	const url = articleUrl();
	await addHighlight(ben, url, PASSAGE, "friends");
	await signIn(context, ada);
	const sent = recordSent(context);
	await openArticle(page, url);
	await expectHighlights(page, [PASSAGE]);

	const lookups = sent.filter(isLookup);
	expect(lookups).not.toEqual([]);
	for (const body of lookups) {
		expect(body).toMatch(/"urlHashPrefix":"[0-9a-f]{4}"/);
	}
	const everything = sent.join("\n");
	expect(everything).not.toContain(new URL(url).hostname);
	expect(everything).not.toContain(new URL(url).pathname);
	expect(everything).not.toMatch(/[0-9a-f]{64}/);
});

test("signed out, a page is not looked up, and a new highlight waits for signing in", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	const url = articleUrl();
	await addHighlight(ada, url, "A third paragraph", "public");
	const sent = recordSent(context);

	await openArticle(page, url);
	await selectText(page, PASSAGE);
	await page.getByRole("button", { name: "Highlight", exact: true }).click();
	await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
	await expectHighlights(page, []);
	expect(sent.filter(isLookup)).toEqual([]);
	expect(sent.join()).not.toContain(url);

	// It is kept, and saved once they have signed in.
	await signIn(context, ada);
	const web = await context.newPage();
	await web.goto(WEB_URL);
	await expectHighlights(page, ["A third paragraph", PASSAGE]);
	// Shows that a lookup would have been noticed above.
	expect(sent.filter(isLookup)).not.toEqual([]);
});
