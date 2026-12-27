import { describe, expect, test } from "bun:test";

import { isPrivatePage } from "./private-page";

describe("isPrivatePage", () => {
	test("covers local names and private networks", () => {
		for (const url of [
			"http://localhost:3000/",
			"http://app.localhost/",
			"http://printer/",
			"http://nas.local/",
			"https://wiki.corp/page",
			"http://router.home.arpa/",
			"http://127.0.0.1/",
			"http://10.1.2.3/",
			"http://172.16.0.1/",
			"http://172.31.255.1/",
			"http://192.168.1.1/admin",
			"http://169.254.169.254/latest",
			"http://100.100.1.1/",
			"http://[::1]:8080/",
			"http://[fd12:3456::1]/",
			"http://[fe80::1]/",
			"http://[::ffff:192.168.0.1]/",
			// Other spellings of 127.0.0.1 and 10.0.0.1.
			"http://2130706433/",
			"http://0x0a.0.0.1/",
			"http://localhost./",
		]) {
			expect([url, isPrivatePage(url)]).toEqual([url, true]);
		}
	});

	test("covers addresses that aren't web pages, or carry a password", () => {
		for (const url of [
			"file:///Users/me/notes.html",
			"chrome-extension://abc/popup.html",
			"about:blank",
			"https://me:secret@example.com/",
			"",
		]) {
			expect([url, isPrivatePage(url)]).toEqual([url, true]);
		}
	});

	test("leaves the public web alone", () => {
		for (const url of [
			"https://example.com/a?b=c",
			"https://localhost.example.com/",
			"https://internal.example.com/",
			"https://www.home.com/",
			"http://172.32.0.1/",
			"http://100.128.0.1/",
			"http://8.8.8.8/",
			"http://[2606:4700::1111]/",
		]) {
			expect([url, isPrivatePage(url)]).toEqual([url, false]);
		}
	});
});
