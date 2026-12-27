import { beforeEach, expect, test } from "bun:test";

import { installBrowserStub } from "../test/setup";
import { type Message, sendMessage } from "./messages";

let sent: Message[];

/** A worker that is stopped while it answers the first `times` messages. */
function interrupt(times: number) {
	(browser as unknown as { runtime: object }).runtime = {
		sendMessage: async (message: Message) => {
			sent.push(message);
			if (sent.length <= times) throw new Error("message channel closed");
			return { success: true };
		},
	};
}

beforeEach(() => {
	installBrowserStub();
	sent = [];
});

const save = { type: "SAVE_BOOKMARK", url: "https://a.b", toCurius: false };

test("a create is repeated with the same id after a lost answer", async () => {
	interrupt(1);
	const message = { ...save, clientId: "id-1" } as Message;
	expect(await sendMessage(message)).toEqual({ success: true } as never);
	expect(sent).toEqual([message, message]);
});

test("a write without an id is never repeated", async () => {
	interrupt(1);
	expect(await sendMessage(save as Message)).toMatchObject({ code: "unknown" });
	expect(sent).toHaveLength(1);
});

test("a create that keeps failing reports an error instead of rejecting", async () => {
	interrupt(9);
	expect(
		await sendMessage({ ...save, clientId: "id-1" } as Message)
	).toMatchObject({ code: "unknown" });
	expect(sent).toHaveLength(3);
});
