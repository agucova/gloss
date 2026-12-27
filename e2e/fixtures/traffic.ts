/** What the extension's worker sends to the server. */

import type { Worker } from "@playwright/test";

type Recorder = typeof globalThis & { sent: string[] };

/** Keep a copy of everything the extension's worker sends from now on. */
export async function record(worker: Worker): Promise<void> {
	await worker.evaluate(() => {
		const scope = globalThis as Recorder;
		scope.sent = [];
		const { fetch } = scope;
		scope.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
			const request = new Request(input, init);
			scope.sent.push(`${request.url} ${await request.clone().text()}`);
			return fetch(request);
		}) as typeof fetch;
		const { send } = WebSocket.prototype;
		WebSocket.prototype.send = function (data) {
			scope.sent.push(String(data));
			send.call(this, data);
		};
	});
}

/** All of it so far, as one text. */
export const readSent = (worker: Worker) =>
	worker.evaluate(() => (globalThis as Recorder).sent.join("\n"));
