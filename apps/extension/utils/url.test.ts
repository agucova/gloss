import { expect, test } from "bun:test";

import * as server from "../../../convex/lib/url";
import { hashPage } from "./url";

test("names a page exactly as the server does", async () => {
	for (const url of [
		"https://Example.com/a/",
		"https://example.com/a//",
		"https://example.com/a?utm_source=x&b=2&a=1#part",
		"https://example.com/caf%C3%A9?q=a+b",
		"https://example.com",
	]) {
		expect(await hashPage(url)).toBe(await server.hashPage(url));
	}
	expect(await hashPage("https://example.com/a#x")).toBe(
		await hashPage("https://example.com/a?fbclid=1")
	);
});
