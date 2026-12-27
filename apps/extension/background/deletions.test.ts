import { beforeEach, expect, test } from "bun:test";

import { installBrowserStub } from "../test/setup";
import { finishDeletions, noteDeletion } from "./deletions";

const NOTE = "gloss.deleting.h1";

beforeEach(() => {
	installBrowserStub();
});

const noted = async () =>
	Object.keys(await browser.storage.session.get(null)).filter((key) =>
		key.startsWith("gloss.deleting.")
	);

test("a deletion is noted before it is sent, and only while it runs", async () => {
	await noteDeletion("h1", "ada", async () => {
		expect(await noted()).toEqual([NOTE]);
		// The worker carrying it out doesn't send it twice.
		await finishDeletions("ada", async () => {
			throw new Error("sent twice");
		});
	});
	expect(await noted()).toEqual([]);

	await noteDeletion("h1", "ada", async () => {
		throw new Error("refused");
	}).catch(() => null);
	expect(await noted()).toEqual([]);
});

test("a restarted worker finishes what was left, and keeps it while offline", async () => {
	await browser.storage.session.set({ [NOTE]: "ada", other: 1 });
	const sent: string[] = [];
	const answer = (outcome: "done" | "refused" | "offline") => (id: string) => {
		sent.push(id);
		return Promise.resolve(outcome);
	};
	await finishDeletions("ada", answer("offline"));
	expect(await noted()).toEqual([NOTE]);
	await finishDeletions("ada", answer("done"));
	expect(await noted()).toEqual([]);
	expect(sent).toEqual(["h1", "h1"]);
});

test("another account's deletion is dropped, not sent", async () => {
	await browser.storage.session.set({ [NOTE]: "ada" });
	await finishDeletions("ben", async () => {
		throw new Error("sent for the wrong account");
	});
	expect(await noted()).toEqual([]);
});
