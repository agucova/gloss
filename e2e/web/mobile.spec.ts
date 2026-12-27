import type { Page } from "@playwright/test";

import { api } from "../../convex/_generated/api";
import { addBookmark, addHighlight, befriend } from "../fixtures/data";
import { expect, test } from "../fixtures/web";

const PHONE = { width: 360, height: 740 };
const LONG_WORD = "Llanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogoch";

/** Names the elements that stick out, so a failure says what to fix. */
async function expectNoOverflow(page: Page) {
	const overflowing = await page.evaluate(() => {
		const width = document.documentElement.clientWidth;
		if (document.documentElement.scrollWidth <= width) return [];
		return [...document.querySelectorAll("body *")]
			.filter((element) => element.getBoundingClientRect().right > width + 1)
			.map((element) => element.outerHTML.slice(0, 120))
			.slice(0, 5);
	});
	expect.soft(overflowing).toEqual([]);
}

test("public pages fit a phone", async ({ page }) => {
	await page.setViewportSize(PHONE);
	for (const route of ["/", "/login", "/install", "/privacy", "/terms"]) {
		await test.step(route, async () => {
			await page.goto(route);
			await expect(page.locator("h1, form").first()).toBeVisible();
			await expectNoOverflow(page);
		});
	}
});

test("signed-in pages fit a phone, even with awkward content", async ({
	newUser,
	signIn,
}) => {
	const [ada, ben] = await Promise.all([newUser("Ada"), newUser("Ben")]);
	await befriend(ada, ben);
	const url = `https://example.com/${"a-very-long-path-segment".repeat(6)}`;
	await addHighlight(ada, url, `${LONG_WORD} ${LONG_WORD}`, "friends");
	await addHighlight(ben, url, `${LONG_WORD}${LONG_WORD}`, "friends");
	await addBookmark(ada, { url, title: LONG_WORD, tags: ["to-read"] });

	const page = await signIn(ada);
	await page.setViewportSize(PHONE);

	// Wait for each page's own content, which is what tends to overflow.
	const routes: Array<[route: string, content: string | RegExp]> = [
		["/", LONG_WORD],
		["/library", LONG_WORD],
		["/read-later", LONG_WORD],
		["/friends", ben.name],
		["/settings", "Export"],
		["/welcome", /curius/i],
		[`/u/${ada.username}`, LONG_WORD],
		[`/u/${ben.username}`, LONG_WORD],
	];
	for (const [route, content] of routes) {
		await test.step(route, async () => {
			await page.goto(route);
			await expect(page.getByText(content).first()).toBeVisible();
			await expectNoOverflow(page);
		});
	}
});

test("the header stays on one line with many friend requests", async ({
	newUser,
	signIn,
}) => {
	const ada = await newUser("Ada");
	const others = await Promise.all(
		Array.from({ length: 12 }, (_, index) => newUser(`Friend ${index}`))
	);
	const me = await ada.client.query(api.users.getMe, {});
	if (!me) throw new Error("Not signed in");
	for (const other of others) {
		await other.client.mutation(api.friendships.sendRequest, {
			addresseeId: me._id,
		});
	}
	const page = await signIn(ada);
	await page.setViewportSize(PHONE);
	await page.goto("/friends");
	const people = page
		.getByRole("navigation", { name: "Main" })
		.getByRole("link", { name: /people.*12/i });
	const menu = page.getByRole("button", { name: /account menu/i });
	await expect(people).toBeVisible();
	const [link, face] = [await people.boundingBox(), await menu.boundingBox()];
	if (!link || !face) throw new Error("Not on the page");
	expect(Math.abs(link.y - face.y)).toBeLessThan(link.height / 2);
	expect(link.x + link.width).toBeLessThanOrEqual(face.x);
	await expectNoOverflow(page);
	await page.screenshot({});
});
