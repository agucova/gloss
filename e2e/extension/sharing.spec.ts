import { api } from "../../convex/_generated/api";
import { WEB_URL } from "../fixtures/backend";
import { addHighlight, befriend, userId } from "../fixtures/data";
import { articleUrl, expect, test } from "../fixtures/extension";
import {
	createHighlight,
	expectHighlights,
	openArticle,
	openHighlight,
} from "../fixtures/highlights";

const PASSAGE = "Knowledge workers often";

test("two people become friends and read each other's highlights", async ({
	newUser,
	openBrowser,
}) => {
	const [ada, ben] = await Promise.all([newUser("Ada"), newUser("Ben")]);
	const [adaBrowser, benBrowser] = await Promise.all([
		openBrowser(ada),
		openBrowser(ben),
	]);
	const url = articleUrl();

	// Ada highlights a passage. Ben, a stranger, sees nothing.
	const adaArticle = await adaBrowser.newPage();
	await openArticle(adaArticle, url);
	await createHighlight(adaArticle, PASSAGE);
	const benArticle = await benBrowser.newPage();
	await openArticle(benArticle, url);
	await expectHighlights(benArticle, []);

	// They become friends in the web app.
	const adaWeb = await adaBrowser.newPage();
	await adaWeb.goto(`${WEB_URL}/u/${ben.username}`);
	await adaWeb.getByRole("button", { name: `Add friend: ${ben.name}` }).click();
	const benWeb = await benBrowser.newPage();
	await benWeb.goto(`${WEB_URL}/friends`);
	await benWeb.getByRole("button", { name: `Accept: ${ada.name}` }).click();
	await expect(
		benWeb.getByRole("button", { name: `More about ${ada.name}` })
	).toBeVisible();

	// Now Ben sees the highlight and leaves a note that Ada can read.
	await openArticle(benArticle, url);
	await expectHighlights(benArticle, [PASSAGE]);
	const benPanel = await openHighlight(benArticle, PASSAGE);
	await expect(benPanel).toHaveAccessibleName(`Highlight by ${ada.name}`);
	await benPanel.getByRole("textbox").fill("I thought so too");
	await benPanel.getByRole("textbox").press("ControlOrMeta+Enter");
	await expect(benPanel.getByText("I thought so too")).toBeVisible();

	await openArticle(adaArticle, url);
	const adaPanel = await openHighlight(adaArticle, PASSAGE);
	await expect(adaPanel.getByText("I thought so too")).toBeVisible();
	await expect(adaPanel.getByText(ben.name)).toBeVisible();
});

test("private highlights and former friends' highlights stay hidden", async ({
	newUser,
	openBrowser,
}) => {
	const [ada, ben] = await Promise.all([newUser("Ada"), newUser("Ben")]);
	await befriend(ada, ben);
	const url = articleUrl();
	await addHighlight(ada, url, PASSAGE, "friends");
	await addHighlight(ada, url, "A third paragraph", "private");

	const page = await (await openBrowser(ben)).newPage();
	await openArticle(page, url);
	await expectHighlights(page, [PASSAGE]);

	await ada.client.mutation(api.friendships.removeFriend, {
		targetUserId: await userId(ben),
	});
	await openArticle(page, url);
	await expectHighlights(page, []);
});

test("a highlight can be removed by its author but not by a friend", async ({
	newUser,
	openBrowser,
}) => {
	const [ada, ben] = await Promise.all([newUser("Ada"), newUser("Ben")]);
	await befriend(ada, ben);
	const url = articleUrl();
	await addHighlight(ada, url, PASSAGE, "friends");
	const [adaPage, benPage] = await Promise.all([
		openBrowser(ada).then((browser) => browser.newPage()),
		openBrowser(ben).then((browser) => browser.newPage()),
	]);
	const remove = /delete|remove/i;

	await openArticle(benPage, url);
	const benPanel = await openHighlight(benPage, PASSAGE);
	await expect(benPanel.getByRole("button", { name: remove })).toHaveCount(0);

	await openArticle(adaPage, url);
	const adaPanel = await openHighlight(adaPage, PASSAGE);
	await adaPanel.getByRole("button", { name: "Delete highlight" }).click();
	await adaPanel
		.getByRole("button", { name: "Confirm: delete highlight" })
		.click();
	await expectHighlights(adaPage, []);

	await openArticle(adaPage, url);
	await expectHighlights(adaPage, []);
});
