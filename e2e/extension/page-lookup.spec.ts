import type { BrowserContext } from "@playwright/test";

import { createHash } from "node:crypto";

import { addHighlight } from "../fixtures/data";
import { articleUrl, expect, test } from "../fixtures/extension";
import {
	createHighlight,
	expectHighlights,
	openArticle,
} from "../fixtures/highlights";
import { readSent, record } from "../fixtures/traffic";

const PASSAGE = "Knowledge workers often";

async function getWorker(context: BrowserContext) {
	return (
		context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"))
	);
}

test("opening a page sends four characters of its hash, never its address", async ({
	newUser,
	openBrowser,
}) => {
	const user = await newUser("Ada");
	const url = articleUrl();
	const { pathname } = new URL(url);
	const hash = createHash("sha256").update(url).digest("hex");
	await addHighlight(user, url, PASSAGE, "private");

	const context = await openBrowser(user);
	const worker = await getWorker(context);
	await record(worker);

	// Requests made by the page itself, apart from loading the article.
	const fromPage: string[] = [];
	context.on("request", (request) => {
		if (request.url() !== url) {
			fromPage.push(`${request.url()} ${request.postData() ?? ""}`);
		}
	});

	const page = await context.newPage();
	await openArticle(page, url);
	// The highlight shows, so the lookup was made and answered.
	await expectHighlights(page, [PASSAGE]);

	const lookup = `${await readSent(worker)}\n${fromPage.join("\n")}`;
	expect(lookup).toContain(`"urlHashPrefix":"${hash.slice(0, 4)}"`);
	expect(lookup).not.toContain(hash.slice(0, 5));
	expect(lookup).not.toContain(pathname.slice(1));
	expect(lookup).not.toContain(new URL(url).hostname);

	// Saving does send the address, which also shows the recorder would see it.
	await createHighlight(page, "A third paragraph ensures");
	await expect.poll(() => readSent(worker)).toContain(pathname.slice(1));
});
