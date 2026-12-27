import { afterEach, describe, expect, it } from "bun:test";

import type { StreamItem } from "../types";

import { groupByPage, listNames } from "./group-by-page";
import { matchCuriusPeople } from "./match-people";
import { mergeFeeds } from "./merge-feeds";
import { curiusNotice } from "./notice";
import {
	getDomain,
	pageKey,
	passageHref,
	safeHref,
	titleFromUrl,
} from "./page-url";
import { distinctHues, personHue } from "./person-tint";
import { moveActive, toSearchHits } from "./search-results";
import { clearSnapshot, readSnapshot, writeSnapshot } from "./snapshot";

const eve = { _id: "eve", name: "Eve" };
const bob = { _id: "bob", name: "Bob" };

function item(extra: Partial<StreamItem>): StreamItem {
	return {
		_id: crypto.randomUUID(),
		savedAt: 1,
		kind: "highlight",
		url: "https://a.test/essay",
		text: "passage",
		user: eve,
		...extra,
	};
}

describe("groupByPage", () => {
	it("gathers activity on one page and ranks pages by latest activity", () => {
		const groups = groupByPage([
			item({ savedAt: 1, user: bob, text: "one" }),
			item({ savedAt: 5, url: "https://b.test/" }),
			item({ savedAt: 9, url: "https://www.a.test/essay/", text: "two" }),
		]);
		expect(groups.map((g) => g.domain)).toEqual(["a.test", "b.test"]);
		expect(groups[0]?.highlights).toHaveLength(2);
	});

	it("takes the title from a bookmark of the same page", () => {
		const [group] = groupByPage([
			item({}),
			item({ kind: "bookmark", text: undefined, title: "An Essay", user: bob }),
		]);
		expect(group?.title).toBe("An Essay");
		expect(group?.savers).toEqual([bob]);
	});

	it("credits someone once when they both saved and highlighted", () => {
		const [group] = groupByPage([
			item({ kind: "bookmark", text: undefined }),
			item({}),
		]);
		expect(group?.savers).toEqual([]);
	});

	it("drops a passage repeated under another id", () => {
		expect(groupByPage([item({}), item({})])[0]?.highlights).toHaveLength(1);
	});
});

describe("listNames", () => {
	it("reads naturally at every length", () => {
		expect(listNames(["A"])).toBe("A");
		expect(listNames(["A", "B"])).toBe("A and B");
		expect(listNames(["A", "B", "C"])).toBe("A, B and C");
		expect(listNames(["A", "B", "C", "D"])).toBe("A, B and 2 others");
	});
});

describe("page urls", () => {
	it("refuses executable and malformed links", () => {
		expect(safeHref("javascript:alert(1)")).toBeUndefined();
		expect(safeHref("data:text/html,x")).toBeUndefined();
		expect(safeHref("nope")).toBeUndefined();
		expect(passageHref("javascript:alert(1)", "x")).toBeUndefined();
	});

	it("treats trailing slash and www as the same page, but not the query", () => {
		expect(pageKey("https://www.a.test/x/")).toBe(pageKey("https://a.test/x"));
		expect(pageKey("https://a.test/w?v=1")).not.toBe(
			pageKey("https://a.test/w?v=2")
		);
	});

	it("names pages from slugs and falls back to the domain for ids", () => {
		expect(titleFromUrl("https://gwern.net/scaling-hypothesis")).toBe(
			"Scaling hypothesis"
		);
		expect(titleFromUrl("https://a.test/top-10-papers.html")).toBe(
			"Top 10 papers"
		);
		expect(titleFromUrl("https://arxiv.org/abs/2001.08361")).toBe("arxiv.org");
		expect(titleFromUrl("https://a.test/p/8f3a91c2")).toBe("a.test");
		expect(titleFromUrl("https://www.a.test/")).toBe("a.test");
		expect(titleFromUrl("https://a.test/%E0%A4%A")).toBe("a.test");
		expect(getDomain("https://www.a.test/x")).toBe("a.test");
	});

	it("links to a passage, escaping text-directive syntax", () => {
		expect(passageHref("https://a.test/x", "well-made, yes")).toBe(
			"https://a.test/x#:~:text=well%2Dmade%2C%20yes"
		);
		expect(passageHref("https://a.test/x#s", "hi there")).toBe(
			"https://a.test/x#s:~:text=hi%20there"
		);
		const long = Array.from({ length: 30 }, (_, i) => `w${i}`).join(" ");
		expect(passageHref("https://a.test/", long)).toBe(
			"https://a.test/#:~:text=w0%20w1%20w2%20w3%20w4%20w5,w24%20w25%20w26%20w27%20w28%20w29"
		);
	});
});

describe("search", () => {
	const row = {
		entityId: "1",
		content: "c",
		url: "https://a.test/x",
		userId: "me",
	};

	it("keeps comments with the passage they are about", () => {
		const [hit] = toSearchHits(
			[
				{
					...row,
					entityType: "comment",
					highlightText: "quoted",
					userId: "eve",
					user: eve,
				},
			],
			"me"
		);
		expect(hit).toMatchObject({
			kind: "comment",
			context: "quoted",
			author: "Eve",
		});
	});

	it("does not name the reader, and drops unlinkable rows", () => {
		const hits = toSearchHits(
			[
				{ ...row, entityType: "highlight", user: { name: "Me" } },
				{ ...row, entityType: "highlight", url: null },
				{ ...row, entityType: "bookmark", url: "javascript:1" },
			],
			"me"
		);
		expect(hits).toHaveLength(1);
		expect(hits[0]?.author).toBeUndefined();
	});

	it("moves through results and wraps", () => {
		expect(moveActive(-1, 1, 3)).toBe(0);
		expect(moveActive(-1, -1, 3)).toBe(2);
		expect(moveActive(2, 1, 3)).toBe(0);
		expect(moveActive(0, -1, 3)).toBe(2);
		expect(moveActive(0, 1, 0)).toBe(-1);
	});
});

describe("snapshot", () => {
	const store = new Map<string, string>();
	globalThis.localStorage = {
		getItem: (k: string) => store.get(k) ?? null,
		setItem: (k: string, v: string) => void store.set(k, v),
		removeItem: (k: string) => void store.delete(k),
	} as Storage;
	afterEach(() => store.clear());

	const snapshot = {
		userId: "me",
		stream: [],
		hasFriends: false,
		readLater: [],
		readLaterTotal: 0,
		highlights: [],
		curiusConnected: false,
	};

	it("round-trips and clears", () => {
		writeSnapshot(snapshot);
		expect(readSnapshot()).toMatchObject(snapshot);
		clearSnapshot();
		expect(readSnapshot()).toBeNull();
	});

	it("ignores corrupt or outdated content", () => {
		store.set("gloss:home", "{oops");
		expect(readSnapshot()).toBeNull();
		store.set("gloss:home", JSON.stringify({ ...snapshot, version: 0 }));
		expect(readSnapshot()).toBeNull();
	});
});

describe("person colours", () => {
	it("stays the same for one person and differs for people side by side", () => {
		expect(personHue("eve")).toBe(personHue("eve"));
		const ids = Array.from({ length: 8 }, (_, i) => `person-${i}`);
		expect(new Set(distinctHues(ids).values()).size).toBe(8);
	});
});

describe("mergeFeeds", () => {
	const ids = (items: StreamItem[]) => items.map((i) => i._id);

	it("interleaves Curius activity by time and keeps the newest", () => {
		const native = [
			item({ _id: "g1", savedAt: 1 }),
			item({ _id: "g3", savedAt: 3 }),
		];
		const curius = [item({ _id: "c2", savedAt: 2, externalId: "2" })];
		expect(ids(mergeFeeds(native, curius, 2))).toEqual(["g3", "c2"]);
	});

	it("drops the Curius copy of something already imported", () => {
		const native = [item({ _id: "g", savedAt: 1, externalId: "7" })];
		const curius = [
			item({ _id: "c-highlight", savedAt: 9, externalId: "7" }),
			item({
				_id: "c-bookmark",
				savedAt: 8,
				externalId: "7",
				kind: "bookmark",
			}),
		];
		expect(ids(mergeFeeds(native, curius, 9))).toEqual(["c-bookmark", "g"]);
	});
});

describe("the same person on Gloss and Curius", () => {
	it("never merges people by name", () => {
		const [group] = groupByPage([
			item({}),
			item({ user: { _id: "curius:7", name: eve.name } }),
		]);
		expect(group?.highlights).toHaveLength(2);
	});

	it("matches verified accounts, and prefers the reader's own note", () => {
		const following = [
			{ id: "1", name: "E", glossUser: eve },
			{ id: "2", name: "Bob", glossUser: null },
			{ id: "3", name: "?", glossUser: eve },
		];
		const links = [{ curiusPersonId: "3", userId: "bob" }];
		const matches = matchCuriusPeople(links, following, [bob, null]);
		expect([...matches]).toEqual([
			["1", eve],
			["3", bob],
		]);
	});

	it("leaves someone unmatched when the noted account is unknown", () => {
		const links = [{ curiusPersonId: "1", userId: "gone" }];
		const following = [{ id: "1", name: "E", glossUser: eve }];
		expect(matchCuriusPeople(links, following, []).size).toBe(0);
	});
});

describe("curiusNotice", () => {
	const paused = {
		connected: true,
		sync: { state: "unreachable", waiting: 0, since: 5 },
	} as const;

	it("says nothing unless connected and something is up", () => {
		expect(curiusNotice(undefined, null)).toBeUndefined();
		expect(curiusNotice({ connected: false }, null)).toBeUndefined();
		expect(curiusNotice({ ...paused, connected: false }, null)).toBeUndefined();
		expect(
			curiusNotice({ connected: true, sync: { state: "ok", waiting: 0 } }, null)
		).toBeUndefined();
	});

	it("stays dismissed for that pause only", () => {
		const key = curiusNotice(paused, null)?.dismissKey ?? null;
		expect(key).not.toBeNull();
		expect(curiusNotice(paused, key)).toBeUndefined();
		const again = { ...paused, sync: { ...paused.sync, since: 6 } };
		expect(curiusNotice(again, key)).toBeDefined();
	});

	it("asks about saving to Curius only when possible and never answered", () => {
		const open = { ...paused, savingToCurius: true };
		expect(
			curiusNotice({ ...open, sendNewSaves: null }, null)?.asksToSend
		).toBe(true);
		for (const status of [
			open,
			{ ...open, sendNewSaves: false },
			{ ...open, sendNewSaves: true },
			{ ...paused, savingToCurius: false, sendNewSaves: null },
		]) {
			expect(curiusNotice(status, null)?.asksToSend).toBeUndefined();
		}
	});

	it("puts a running import before a pause", () => {
		const running = { ...paused, lastImportStatus: "running" };
		expect(
			curiusNotice({ ...running, linksProcessed: 80, expectedLinks: 214 }, null)
				?.text
		).toBe("Bringing over your library: 80 of 214 pages");
		expect(curiusNotice(running, null)?.text).toBe(
			"Bringing over your library…"
		);
	});
});
