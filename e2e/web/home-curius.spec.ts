import type { Page } from "@playwright/test";

import { api } from "../../convex/_generated/api";
import { CONVEX_SITE_URL, type TestUser, WEB_URL } from "../fixtures/backend";
import { befriend } from "../fixtures/data";
import { expect, test } from "../fixtures/web";

const QUOTE = "Books are surprisingly bad at conveying knowledge";

async function setUpCurius(user: TestUser, body: Record<string, unknown>) {
	const response = await fetch(`${CONVEX_SITE_URL}/api/_dev/curius`, {
		method: "POST",
		headers: { "Content-Type": "application/json", Origin: WEB_URL },
		body: JSON.stringify({ email: user.email, ...body }),
	});
	if (!response.ok) throw new Error(await response.text());
}

/** Connect the user's stand-in for Curius, which starts its import. */
async function connect(
	user: TestUser,
	{ failImport = false, ...curius }: Record<string, unknown> = {}
) {
	await setUpCurius(user, {
		account: {
			id: `curius-${user.username}`,
			name: user.name,
			handle: user.username,
		},
		library: [{ url: "https://example.com/a", title: "A" }],
		...curius,
	});
	const result = await user.client.action(api.curius.beginConnect, {
		session: {
			name: "__Secure-better-auth.session_token",
			value: "test-session",
		},
	});
	expect(result).toEqual({ ok: true, reconnected: false });
	if (failImport) await setUpCurius(user, { failWith: 503 });
	await user.client.mutation(api.curius.confirmConnect, {
		visibility: "friends",
	});
}

/**
 * Report syncing as paused, which only a real outage can cause.
 * Returns how many times the page has been told.
 */
async function pauseSync(page: Page, since: () => number) {
	let told = 0;
	await page.routeWebSocket(/convex\.cloud/, (socket) => {
		const server = socket.connectToServer();
		server.onMessage((message) => {
			socket.send(
				typeof message === "string"
					? message
							.replaceAll(/"sync":\{[^}]*\},?/g, "")
							.replaceAll(
								'"connected":true',
								`"connected":true,"sync":{"state":"unreachable","waiting":0,"since":${since()}}`
							)
					: message
			);
			if (message.toString().includes('"connected":true')) told++;
		});
	});
	return () => told;
}

test("friends on Curius join the stream, and shared quotes appear once", async ({
	newUser,
	signIn,
}) => {
	const [reader, friend] = await Promise.all([
		newUser("Robin"),
		newUser("Bob"),
	]);
	await befriend(friend, reader);
	await connect(reader, {
		friendHighlights: [
			{
				url: "https://andymatuschak.org/books",
				text: QUOTE,
				author: { id: "c-bob", name: friend.name },
			},
			{
				url: "https://example.com/reward-is-not-the-target",
				title: "Reward is not the optimization target",
				text: "Reward chisels cognition into an agent",
				author: { id: "c-priya", name: "Priya N" },
			},
		],
	});
	const account = await friend.client.query(api.users.getMe, {});
	await reader.client.mutation(api.curius.linkPerson, {
		curiusPersonId: "c-bob",
		userId: account?._id ?? null,
	});
	await friend.client.mutation(api.highlights.create, {
		url: "https://andymatuschak.org/books/",
		text: QUOTE,
		visibility: "friends",
		selector: {
			quote: {
				type: "TextQuoteSelector",
				exact: QUOTE,
				prefix: "",
				suffix: "",
			},
		},
	});
	const page = await signIn(reader);
	await page.goto("/");
	await expect(
		page.getByText("Reward is not the optimization target")
	).toBeVisible();
	await expect(page.getByText(QUOTE)).toHaveCount(1);
	await expect(page.getByRole("link", { name: friend.name })).toHaveAttribute(
		"href",
		`/u/${friend.username}`
	);
});

test("a Curius friend marked as one person with a Gloss friend shows as them", async ({
	newUser,
	signIn,
}) => {
	const [reader, friend] = await Promise.all([
		newUser("Robin"),
		newUser("Priya"),
	]);
	await befriend(friend, reader);
	await friend.client.mutation(api.bookmarks.create, {
		url: "https://example.com/elsewhere",
		title: "Elsewhere",
	});
	await connect(reader, {
		friendHighlights: [
			{
				url: "https://example.com/an-essay",
				title: "An essay",
				text: "Something only on Curius",
				author: { id: "c-priya", name: "P. on Curius" },
			},
		],
	});
	const account = await friend.client.query(api.users.getMe, {});
	await reader.client.mutation(api.curius.linkPerson, {
		curiusPersonId: "c-priya",
		userId: account?._id ?? null,
	});

	const page = await signIn(reader);
	await page.goto("/");
	const essay = page.getByRole("article").filter({ hasText: "An essay" });
	await expect(essay.getByRole("link", { name: friend.name })).toBeVisible();
	await expect(page.getByText("P. on Curius")).toBeHidden();
});

test("an unfinished import shows its progress", async ({ newUser, signIn }) => {
	const reader = await newUser("Robin");
	await connect(reader, { failImport: true });
	const page = await signIn(reader);
	await page.goto("/");
	await expect(
		page.getByText("Bringing over your library: 0 of 1 pages")
	).toBeVisible();
});

test("saving to Curius is asked about once, and only when it is possible", async ({
	newUser,
	signIn,
}) => {
	const [reader, other] = await Promise.all([newUser("Robin"), newUser("Sam")]);
	await Promise.all([
		connect(reader, { savingToCurius: true }),
		connect(other, { savingToCurius: false }),
	]);
	const page = await signIn(reader);
	await page.goto("/");
	const question = page.getByText("New saves can go to your Curius too");
	await expect(question).toBeVisible();
	await page.getByRole("button", { name: "No thanks" }).click();
	await expect(question).toBeHidden();
	const status = await reader.client.query(api.curius.getConnectionStatus, {});
	expect(status).toMatchObject({ sendNewSaves: false });

	const otherPage = await signIn(other);
	await otherPage.goto("/");
	await expect(
		otherPage.getByRole("heading", { name: "From friends" })
	).toBeVisible();
	await expect(otherPage.getByText("New saves can go")).toBeHidden();
});

test("a paused sync shows one line that never moves the page", async ({
	newUser,
	signIn,
}) => {
	const reader = await newUser("Robin");
	await connect(reader, { savingToCurius: false });
	const page = await signIn(reader);
	let since = 5;
	const told = await pauseSync(page, () => since);
	await page.addInitScript(() => {
		const w = window as unknown as { shift: number };
		w.shift = 0;
		new PerformanceObserver((list) => {
			for (const entry of list.getEntries()) {
				w.shift += (entry as unknown as { value: number }).value;
			}
		}).observe({ type: "layout-shift", buffered: true });
	});

	await page.goto("/");
	const line = page.getByText("Syncing to Curius is temporarily paused.");
	const content = page.getByRole("heading", { name: "From friends" });
	await expect(line).toBeVisible();
	await expect(page.getByRole("link", { name: "Details" })).toHaveAttribute(
		"href",
		"/settings#curius"
	);
	// Layout shifts are reported once the frame that caused them is painted.
	await page.evaluate(
		() =>
			new Promise((resolve) =>
				requestAnimationFrame(() => requestAnimationFrame(resolve))
			)
	);
	expect(
		await page.evaluate(() => (window as unknown as { shift: number }).shift)
	).toBeLessThan(0.01);

	const before = await content.boundingBox();
	await page.getByRole("button", { name: "Dismiss" }).click();
	await expect(line).toBeHidden();
	expect(await content.boundingBox()).toEqual(before);

	const toldBeforeReload = told();
	await page.reload();
	await expect(content).toBeVisible();
	await expect.poll(told).toBeGreaterThan(toldBeforeReload);
	await expect(line).toBeHidden();

	since = 6;
	await page.reload();
	await expect(line).toBeVisible();
});
