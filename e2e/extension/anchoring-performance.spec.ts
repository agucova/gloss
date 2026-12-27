/** What highlighting costs on a very long page. */

import { addHighlight } from "../fixtures/data";
import { expect, launchBrowser, test } from "../fixtures/extension";
import { expectHighlights, openArticle } from "../fixtures/highlights";

const PARAGRAPHS = 8000;
const HIGHLIGHTS = 40;

/** About 3.5 MB of text, several times the longest essays on the web. */
function longArticle(): string {
	const body = Array.from({ length: PARAGRAPHS }, (_, i) => {
		const words = Array.from(
			{ length: 60 },
			(_unused, j) => `word${(i * 31 + j * 17) % 977}`
		);
		return `<p>Paragraph ${i} opens here. ${words.join(" ")}.</p>`;
	});
	return `<!doctype html><title>Long</title><aside></aside><main>${body.join("")}</main>`;
}

test("a very long article stays responsive while it changes", async ({
	newUser,
}, testInfo) => {
	// Loading and tracing this much text takes long on a busy machine. The
	// limits below are what matters.
	test.slow();
	const reader = await newUser("Reader");
	const context = await launchBrowser(reader);
	const url = `https://long.e2e.example.com/${testInfo.testId}-${Date.now()}`;
	const html = longArticle();
	await context.route(url, (route) =>
		route.fulfill({ contentType: "text/html", body: html })
	);
	const texts = Array.from(
		{ length: HIGHLIGHTS },
		(_, i) => `Paragraph ${i * 199} opens here.`
	);
	await Promise.all(
		texts.map((text) => addHighlight(reader, url, text, "friends"))
	);

	const page = await context.newPage();
	await page.addInitScript(() => {
		const tasks: number[] = [];
		Object.assign(window, { longTasks: tasks });
		new PerformanceObserver((list) => {
			for (const { duration } of list.getEntries()) tasks.push(duration);
		}).observe({ type: "longtask" });
	});
	await openArticle(page, url);
	await expectHighlights(page, texts);

	const readTasks = () =>
		page.evaluate(() =>
			(window as unknown as { longTasks: number[] }).longTasks.splice(0)
		);
	const loading = await readTasks();

	// Five seconds of a page that never stops changing.
	await page.evaluate(async () => {
		const aside = document.querySelector("aside")!;
		const end = performance.now() + 5000;
		while (performance.now() < end) {
			aside.textContent = String(performance.now());
			// oxlint-disable-next-line no-await-in-loop -- one change per frame
			await new Promise(requestAnimationFrame);
		}
	});
	const churning = await readTasks();
	const blocked = churning.reduce((sum, duration) => sum + duration, 0);

	testInfo.annotations.push({
		type: "cost",
		description: JSON.stringify({ bytes: html.length, loading, churning }),
	});
	expect(Math.max(0, ...churning)).toBeLessThan(200);
	expect(blocked).toBeLessThan(1000);
	await expectHighlights(page, texts);
	await context.close();
});
