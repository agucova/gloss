/** The interface on the page: notes, controls, and recovery from failures. */

import type { BrowserContext, Page } from "@playwright/test";

import { createHash } from "node:crypto";

import type { TestUser } from "../fixtures/backend";

import { api } from "../../convex/_generated/api";
import { CONVEX_URL, endSessions } from "../fixtures/backend";
import { addHighlight, befriend, highlightsOn, userId } from "../fixtures/data";
import { articleUrl, expect, signIn, test } from "../fixtures/extension";
import {
	createHighlight,
	expectHighlights,
	highlightedTexts,
	openArticle,
	openHighlight,
	selectText,
	waitForGloss,
} from "../fixtures/highlights";

const PASSAGE = "Knowledge workers often";

async function addNote(
	user: TestUser,
	highlightId: Awaited<ReturnType<typeof addHighlight>>["_id"],
	content: string
) {
	await user.client.mutation(api.comments.create, { highlightId, content });
}

/** Where the lines of the page's first highlight are. */
const passageBox = (page: Page) =>
	page.evaluate(() => {
		const names = [...CSS.highlights.keys()].filter((name) =>
			/^gloss-(own|friend)/.test(name)
		);
		const [range] = names.flatMap((name) => [
			...(CSS.highlights.get(name) ?? []),
		]) as Range[];
		const { top, bottom } = range!.getBoundingClientRect();
		return { top, bottom };
	});

/** Whether a highlight that is not saved yet is shown. */
const unsavedTexts = (page: Page) =>
	page.evaluate(() =>
		[...(CSS.highlights.get("gloss-pending") ?? [])].map(String)
	);

/** Fail every request the extension's worker makes to the backend. */
async function goOffline(context: BrowserContext): Promise<void> {
	await context.setOffline(true);
}

/** End the user's sessions once the extension's own token has run out. */
async function expireSession(
	context: BrowserContext,
	extensionId: string,
	user: TestUser
): Promise<void> {
	await endSessions(user);
	const popup = await context.newPage();
	await popup.goto(`chrome-extension://${extensionId}/popup.html`);
	await popup.evaluate(() =>
		(
			globalThis as unknown as {
				chrome: { storage: { session: { clear: () => Promise<void> } } };
			}
		).chrome.storage.session.clear()
	);
	await popup.close();
}

test("a note can mention a friend and be replied to", async ({
	context,
	page,
	newUser,
}) => {
	const [ada, ben] = await Promise.all([newUser("Ada"), newUser("Ben")]);
	await befriend(ada, ben);
	await signIn(context, ada);
	const url = articleUrl();
	const highlight = await addHighlight(ben, url, PASSAGE, "friends");
	await addNote(ben, highlight._id, "See **this** part");
	await openArticle(page, url);

	const panel = await openHighlight(page, PASSAGE);
	await expect(panel.locator("strong", { hasText: /^this$/ })).toBeVisible();
	await panel.getByRole("article").hover();
	await panel.getByRole("button", { name: "Reply" }).click();
	const input = panel.getByRole("textbox", { name: "Write a reply" });
	await expect(input).toBeFocused();
	await page.keyboard.type("Agreed, @Ben");
	await panel.getByRole("option", { name: ben.name }).click();
	await expect(input).toHaveValue(`Agreed, @${ben.name} `);
	await page.keyboard.press("ControlOrMeta+Enter");
	await expect(panel.getByRole("article")).toHaveCount(2);

	const notes = await ada.client.query(api.comments.getForHighlight, {
		highlightId: highlight._id,
	});
	const reply = notes.find(({ content }) => content.startsWith("Agreed"));
	expect(reply?.mentions.map(({ name }) => name)).toEqual([ben.name]);
	expect(reply?.parentId).toBeTruthy();
});

test("a note can be written while the highlight is being saved", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await signIn(context, ada);
	await openArticle(page, articleUrl());
	await selectText(page, PASSAGE);
	await page.getByRole("button", { name: "Comment", exact: true }).click();
	await page.keyboard.type("Typed at once");
	const panel = page.getByRole("dialog", { name: "Highlight by you" });
	await expect(panel.getByRole("button", { name: "Send" })).toBeEnabled();
	await expect(panel.getByRole("textbox")).toHaveValue("Typed at once");
	await page.keyboard.press("ControlOrMeta+Enter");
	await expect(panel.getByRole("article")).toContainText("Typed at once");
});

test("a comment sent before its highlight is saved goes out after it", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await signIn(context, ada);
	const url = articleUrl();
	await openArticle(page, url);
	const release = Promise.withResolvers<void>();
	await context.route(`${CONVEX_URL}/api/mutation`, async (route) => {
		if (route.request().postData()?.includes("highlights:create")) {
			await release.promise;
		}
		await route.continue();
	});
	await selectText(page, PASSAGE);
	await page.getByRole("button", { name: "Comment", exact: true }).click();
	await page.keyboard.type("Sent too soon");
	await page.keyboard.press("ControlOrMeta+Enter");
	const panel = page.getByRole("dialog", { name: "Highlight by you" });
	await expect(panel.getByRole("button", { name: "Sending" })).toBeDisabled();
	expect(await highlightsOn(ada, url)).toEqual([]);

	release.resolve();
	await expect(panel.getByRole("article")).toContainText("Sent too soon");
	await expect(panel.getByRole("textbox")).toHaveValue("");
});

test("the audience can be changed on the page", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await signIn(context, ada);
	const url = articleUrl();
	await addHighlight(ada, url, PASSAGE, "friends");
	await openArticle(page, url);
	const panel = await openHighlight(page, PASSAGE);
	const audience = panel.getByRole("combobox", {
		name: "Who can see this highlight",
	});
	await expect(audience).toHaveValue("friends");
	await audience.selectOption("Only me");
	await expect
		.poll(async () => {
			const saved = await highlightsOn(ada, url);
			return saved.map(({ visibility }) => visibility);
		})
		.toEqual(["private"]);
});

test("deleting asks first", async ({ context, page, newUser }) => {
	const ada = await newUser("Ada");
	await signIn(context, ada);
	const url = articleUrl();
	await addHighlight(ada, url, PASSAGE, "private");
	await openArticle(page, url);
	const panel = await openHighlight(page, PASSAGE);
	await panel.getByRole("button", { name: "Delete highlight" }).click();
	await expectHighlights(page, [PASSAGE]);
	await panel.getByRole("button", { name: /^Confirm/ }).click();
	await expect(panel).toHaveCount(0);
	await expectHighlights(page, []);
	await expect.poll(() => highlightsOn(ada, url)).toEqual([]);
});

test("notes show beside the text, and the indicator moves", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await signIn(context, ada);
	const url = articleUrl();
	const highlight = await addHighlight(ada, url, PASSAGE, "private");
	await addNote(ada, highlight._id, "Remember this");
	await openArticle(page, url);

	const indicator = page.getByRole("button", {
		name: "1 comment on this page",
	});
	const note = page.getByRole("button", { name: /Remember this/ });
	await expect(indicator).toBeVisible();
	await expect(note).toHaveCount(0);
	await indicator.click();
	const list = page.getByRole("dialog", { name: "Highlights on this page" });
	await list.getByRole("switch", { name: "Show comments beside" }).check();
	await list.getByRole("button", { name: "Close" }).click();
	await expect(note).toBeVisible();

	const drag = async (x: number, y: number) => {
		const box = (await indicator.boundingBox())!;
		await page.mouse.move(box.x + 10, box.y + 10);
		await page.mouse.down();
		await page.mouse.move(x, y, { steps: 5 });
		await page.mouse.up();
	};
	await drag(100, 600);
	const { width, height } = page.viewportSize()!;
	await expect
		.poll(async () => {
			const box = (await indicator.boundingBox())!;
			return { left: box.x < width / 2, bottom: box.y > height / 2 };
		})
		.toEqual({ left: true, bottom: true });
	// Dragging is not a click.
	await expect(list).toHaveCount(0);
	await expect(note).toBeVisible();

	await page.reload();
	await waitForGloss(page);
	await expect(note).toBeVisible();
	await expect
		.poll(async () => ((await indicator.boundingBox())?.x ?? 9999) < width / 2)
		.toBe(true);

	await drag(width / 2, height - 45);
	await expectHighlights(page, []);
	await expect(page.locator("#gloss-root")).toHaveCount(0);
	await page.reload();
	await page.waitForTimeout(1000);
	await expect(page.locator("#gloss-root")).toHaveCount(0);
});

test("a thread sits beside the text, or below it if there is no room", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await signIn(context, ada);
	const url = articleUrl();
	await addHighlight(ada, url, PASSAGE, "private");
	await openArticle(page, url);
	const layout = async (css: string, width: number) => {
		await page.setViewportSize({ width, height: 720 });
		await page.evaluate((text) => {
			document.querySelector("#layout")?.remove();
			const style = document.createElement("style");
			style.id = "layout";
			style.textContent = `aside { position: fixed; top: 0; height: 100vh; width: 300px } ${text}`;
			document.head.append(style);
		}, css);
		const panel = await openHighlight(page, PASSAGE);
		const box = (await panel.boundingBox())!;
		const column = (await page
			.locator("p", { hasText: PASSAGE })
			.boundingBox())!;
		await page.keyboard.press("Escape");
		if (box.x >= column.x + column.width) return "right";
		if (box.x + box.width <= column.x) return "left";
		expect(box.x).toBeGreaterThanOrEqual(0);
		expect(box.x + box.width).toBeLessThanOrEqual(width);
		const passage = await passageBox(page);
		expect(box.y).toBeGreaterThanOrEqual(passage.bottom);
		return "below";
	};
	await page.evaluate(() => {
		const sidebar = document.createElement("aside");
		sidebar.innerHTML = "<p>Related reading</p>".repeat(30);
		document.body.append(sidebar);
	});
	const centered = "article { width: 560px; margin: 0 auto }";
	expect(await layout(`${centered} aside { display: none }`, 1280)).toBe(
		"right"
	);
	expect(await layout(`${centered} aside { right: 20px }`, 1280)).toBe("left");
	expect(
		await layout("article { width: 700px } aside { right: 0 }", 1100)
	).toBe("below");
	expect(await layout("aside { display: none }", 390)).toBe("below");
});

test("a site that is turned off is never looked up", async ({
	context,
	page,
	extensionId,
	newUser,
}) => {
	// Signed out, nothing is looked up anywhere.
	await signIn(context, await newUser("Ada"));
	const settings = await context.newPage();
	await settings.goto(`chrome-extension://${extensionId}/popup.html`);
	const setDisabled = (domains: string[]) =>
		settings.evaluate(
			(glossDisabledDomains) =>
				(
					globalThis as unknown as {
						chrome: {
							storage: { sync: { set: (items: object) => Promise<void> } };
						};
					}
				).chrome.storage.sync.set({ glossDisabledDomains }),
			domains
		);
	const url = new URL(articleUrl());
	await setDisabled([url.hostname]);
	await settings.goto("about:blank");

	const lookups: string[] = [];
	context.on("request", (request) => {
		if (request.url().startsWith(CONVEX_URL)) {
			lookups.push(request.postData() ?? "");
		}
	});
	// The popup's own requests can still be under way.
	await expect(async () => {
		lookups.length = 0;
		await page.waitForTimeout(1000);
		expect(lookups).toEqual([]);
	}).toPass();

	await page.goto(url.href);
	await page.waitForTimeout(1000);
	await page.evaluate(() => history.pushState(null, "", "/elsewhere"));
	await page.waitForTimeout(1500);
	expect(lookups).toEqual([]);

	// Turning it on again needs no reload, and shows the listener works.
	await settings.goto(`chrome-extension://${extensionId}/popup.html`);
	await setDisabled([]);
	await waitForGloss(page);
	expect(lookups.length).toBeGreaterThan(0);
});

test("looking a page up does not say which page it is", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await signIn(context, ada);
	const url = articleUrl();
	const highlight = await addHighlight(ada, url, PASSAGE, "private");
	await addNote(ada, highlight._id, "A note to load");
	const hash = createHash("sha256").update(url).digest("hex");

	const sent: string[] = [];
	context.on("request", (request) => {
		if (request.url().startsWith(CONVEX_URL)) {
			sent.push(request.url() + (request.postData() ?? ""));
		}
	});
	await openArticle(page, url);
	await expectHighlights(page, [PASSAGE]);
	// The note arrived along with the highlight.
	await expect(
		page.getByRole("button", { name: "1 comment on this page" })
	).toBeVisible();
	await page.waitForTimeout(1500);

	const all = sent.join("\n");
	expect(all).toContain(`"${hash.slice(0, 4)}"`);
	expect(all).not.toContain(hash.slice(0, 5));
	expect(all).not.toContain(new URL(url).pathname.slice(1));
	expect(all).not.toContain(new URL(url).hostname);
	expect(all).not.toContain(highlight._id);

	// Opening the thread is what names the highlight.
	await openHighlight(page, PASSAGE);
	await expect.poll(() => sent.join("\n")).toContain(highlight._id);
});

test("a thread too long to send along loads when it is opened", async ({
	context,
	page,
	newUser,
}) => {
	// Each writes few enough notes to stay within the rate limit.
	const [ada, ...friends] = await Promise.all(
		["Ada", "Ben", "Cleo", "Dan", "Eve", "Finn"].map((name) => newUser(name))
	);
	if (!ada) throw new Error("No users");
	await Promise.all(friends.map((friend) => befriend(ada, friend)));
	await signIn(context, ada);
	const url = articleUrl();
	const highlight = await addHighlight(ada, url, PASSAGE, "friends");
	// More than the 50 that are sent along.
	for (let i = 0; i < 9; i++) {
		// oxlint-disable-next-line no-await-in-loop -- a thread has an order
		await Promise.all(
			[ada, ...friends].map((user) =>
				addNote(user, highlight._id, `Note ${i}.`)
			)
		);
	}
	await openArticle(page, url);
	await expect(
		page.getByRole("button", { name: "0+ comments on this page" })
	).toBeVisible();
	await page.getByRole("button", { name: "Open to load comments" }).click();
	const panel = page.getByRole("dialog", { name: "Highlight by you" });
	await panel.getByRole("button", { name: "Show 49 earlier comments" }).click();
	await expect(panel.getByRole("article")).toHaveCount(54);
});

test("the popup is told when a page's highlights did not load", async ({
	context,
	page,
	extensionId,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await signIn(context, ada);
	const url = articleUrl();
	await addHighlight(ada, url, PASSAGE, "private");
	await openArticle(page, url);
	const popup = await context.newPage();
	await popup.goto(`chrome-extension://${extensionId}/popup.html`);
	const ask = () =>
		popup.evaluate(async (address) => {
			const { tabs } = (
				globalThis as unknown as {
					chrome: {
						tabs: {
							query: (filter: object) => Promise<{ id: number; url: string }[]>;
							sendMessage: (
								id: number,
								message: object
							) => Promise<{ highlights: unknown[]; incomplete: boolean }>;
						};
					};
				}
			).chrome;
			const tab = (await tabs.query({})).find((t) => t.url === address);
			const answer = await tabs.sendMessage(tab!.id, {
				type: "GET_PAGE_HIGHLIGHTS",
			});
			return [answer.highlights.length, answer.incomplete];
		}, page.url());
	expect(await ask()).toEqual([1, false]);

	await goOffline(context);
	await page.evaluate(() => history.pushState(null, "", "/elsewhere"));
	await expect.poll(ask, { timeout: 20_000 }).toEqual([0, true]);
});

test("highlights are reachable with the keyboard alone", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await signIn(context, ada);
	const url = articleUrl();
	await addHighlight(ada, url, PASSAGE, "private");
	await addHighlight(ada, url, "Text that was edited away", "private");
	await openArticle(page, url);

	const entry = page.getByRole("button", { name: "2 highlights on this page" });
	await expect(entry).toBeAttached();
	await entry.focus();
	await page.keyboard.press("Enter");
	const list = page.getByRole("dialog", { name: "Highlights on this page" });
	await expect(list).toContainText("No longer found on this page");
	await expect(list).toContainText("Text that was edited away");
	await list.getByRole("button", { name: new RegExp(PASSAGE) }).focus();
	await page.keyboard.press("Enter");
	const panel = page.getByRole("dialog", { name: "Highlight by you" });
	await expect(panel).toBeVisible();
	await panel.getByRole("textbox").focus();
	await page.keyboard.press("Escape");
	await expect(panel).toHaveCount(0);
});

test("a highlight made offline is kept and saved on reconnecting", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await signIn(context, ada);
	const url = articleUrl();
	await openArticle(page, url);
	await goOffline(context);
	await selectText(page, PASSAGE);
	await page.getByRole("button", { name: "Highlight", exact: true }).click();
	await expect(page.getByRole("status")).toContainText(/offline|Couldn't save/);
	expect(await unsavedTexts(page)).toEqual([PASSAGE]);
	expect(await highlightedTexts(page)).toEqual([]);

	await context.setOffline(false);
	await expectHighlights(page, [PASSAGE]);
	await expect(page.getByRole("status")).toBeEmpty();
	const saved = await highlightsOn(ada, url);
	expect(saved.map(({ text }) => text)).toEqual([PASSAGE]);
});

test("a note that fails to send is not lost", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await signIn(context, ada);
	const url = articleUrl();
	await addHighlight(ada, url, PASSAGE, "private");
	await openArticle(page, url);
	const panel = await openHighlight(page, PASSAGE);
	await goOffline(context);
	const input = panel.getByRole("textbox");
	await input.fill("Do not lose me");
	await input.press("ControlOrMeta+Enter");
	await expect(panel.getByRole("alert")).not.toBeEmpty({ timeout: 20_000 });
	await expect(input).toHaveValue("Do not lose me");

	await panel.getByRole("button", { name: "Close" }).click();
	await context.setOffline(false);
	await openHighlight(page, PASSAGE);
	await expect(input).toHaveValue("Do not lose me");
	await input.press("ControlOrMeta+Enter");
	await expect(panel.getByRole("article")).toContainText("Do not lose me");
});

test("saving again after a lost answer makes no second copy", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await signIn(context, ada);
	const url = articleUrl();
	await openArticle(page, url);

	/** Let the server do the next `path` call, but lose what it answers. */
	const loseAnswer = async (path: string) => {
		let isLost = false;
		await context.route(`${CONVEX_URL}/api/mutation`, async (route) => {
			if (isLost || !route.request().postData()?.includes(path)) {
				await route.continue();
				return;
			}
			isLost = true;
			await route.fetch();
			await route.abort();
		});
		return () => isLost;
	};

	const lostHighlight = await loseAnswer("highlights:create");
	await selectText(page, PASSAGE);
	await page.getByRole("button", { name: "Highlight", exact: true }).click();
	await page.getByRole("button", { name: "Retry" }).click();
	await expectHighlights(page, [PASSAGE]);
	expect(lostHighlight()).toBe(true);
	expect(await highlightsOn(ada, url)).toHaveLength(1);

	const lostNote = await loseAnswer("comments:create");
	const panel = await openHighlight(page, PASSAGE);
	await panel.getByRole("textbox").fill("Only once");
	await page.keyboard.press("ControlOrMeta+Enter");
	await expect(panel.getByRole("alert")).not.toBeEmpty();
	expect(lostNote()).toBe(true);
	await panel.getByRole("button", { name: "Send" }).click();
	await expect(panel.getByRole("textbox")).toHaveValue("");
	await expect(panel.getByRole("article")).toHaveCount(1);
	const [highlight] = await highlightsOn(ada, url);
	const notes = await ada.client.query(api.comments.getForHighlight, {
		highlightId: highlight!._id,
	});
	expect(notes).toHaveLength(1);
});

test("an expired session keeps the highlight and asks to sign in", async ({
	context,
	extensionId,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await signIn(context, ada);
	await openArticle(page, articleUrl());
	await expireSession(context, extensionId, ada);
	await selectText(page, PASSAGE);
	await page.getByRole("button", { name: "Highlight", exact: true }).click();
	const status = page.getByRole("status");
	await expect(status.getByRole("button", { name: "Sign in" })).toBeVisible();
	expect(await unsavedTexts(page)).toEqual([PASSAGE]);
});

test("signed out, a highlight waits for signing in", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	const url = articleUrl();
	await openArticle(page, url);
	await selectText(page, PASSAGE);
	await page.getByRole("button", { name: "Highlight", exact: true }).click();
	const status = page.getByRole("status");
	await expect(status).toContainText("Sign in to save this highlight.");

	const signInPage = context.waitForEvent("page");
	await status.getByRole("button", { name: "Sign in" }).click();
	expect((await signInPage).url()).toContain("/login");
	await (await signInPage).close();
	await signIn(context, ada);
	const web = await context.newPage();
	await web.goto("http://localhost:3001");

	await expectHighlights(page, [PASSAGE]);
	const saved = await highlightsOn(ada, url);
	const id = await userId(ada);
	expect(
		saved.filter((highlight) => highlight.userId === id).map(({ text }) => text)
	).toEqual([PASSAGE]);
	const panel = await openHighlight(page, PASSAGE);
	await expect(panel).toHaveAccessibleName("Highlight by you");
});

test("discarding an unsaved highlight removes it", async ({ page }) => {
	await openArticle(page, articleUrl());
	await selectText(page, PASSAGE);
	await page.getByRole("button", { name: "Highlight", exact: true }).click();
	await page.getByRole("button", { name: "Discard" }).click();
	await expect.poll(() => unsavedTexts(page)).toEqual([]);
	await expect(page.getByRole("status")).toBeEmpty();
});

test("a highlight made on one article is not carried to the next", async ({
	context,
	page,
	newUser,
}) => {
	await signIn(context, await newUser("Ada"));
	await openArticle(page, articleUrl());
	await createHighlight(page, PASSAGE);
	await page.evaluate(() => history.pushState(null, "", "/another-article"));
	await expectHighlights(page, []);
	await page.goBack();
	await expectHighlights(page, [PASSAGE]);
});

test("highlighting, commenting and deleting work without https", async ({
	context,
	page,
	newUser,
}) => {
	const ada = await newUser("Ada");
	await signIn(context, ada);
	const url = articleUrl().replace("https:", "http:");
	await page.route(url, (route) =>
		route.fulfill({
			contentType: "text/html",
			body: "<p>Some words to select on this page.</p>",
		})
	);
	await openArticle(page, url);
	// Browsers leave out some features here that https pages have.
	expect(await page.evaluate(() => isSecureContext)).toBe(false);
	await createHighlight(page, "words to select");
	await expect.poll(() => highlightsOn(ada, url)).toHaveLength(1);
	const panel = await openHighlight(page, "words to select");
	await panel.getByRole("textbox").fill("Saved as well");
	await page.keyboard.press("ControlOrMeta+Enter");
	await expect(panel.getByRole("article")).toContainText("Saved as well");

	await panel.getByRole("button", { name: "Delete highlight" }).click();
	await panel.getByRole("button", { name: /^Confirm/ }).click();
	await expectHighlights(page, []);
	await expect.poll(() => highlightsOn(ada, url)).toEqual([]);
});
