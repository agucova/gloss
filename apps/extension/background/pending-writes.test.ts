import { expect, test } from "bun:test";

import { trackWrite, writesSettled } from "./pending-writes";

test("a read waits for writes that started before it, even failing ones", async () => {
	const succeeding = Promise.withResolvers<string>();
	const failing = Promise.withResolvers<string>();
	const first = trackWrite(succeeding.promise);
	const second = trackWrite(failing.promise).catch(() => "failed");

	let hasRead = false;
	async function read() {
		await writesSettled();
		hasRead = true;
	}
	const reading = read();

	succeeding.resolve("saved");
	expect(await first).toBe("saved");
	expect(hasRead).toBe(false);

	failing.reject(new Error("offline"));
	expect(await second).toBe("failed");
	await reading;
	expect(hasRead).toBe(true);
});

test("finished writes hold nothing up", async () => {
	await trackWrite(Promise.resolve());
	await writesSettled();
});
