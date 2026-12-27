import { afterEach, describe, expect, it } from "bun:test";

import type { StreamItem } from "../types";

import { groupByPage, isSamePassage, listNames } from "./group-by-page";
import { initials } from "./initials";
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
import { personColor, personColors, personKey } from "./person-color";
import { rankPages } from "./rank-pages";
import { relativeDay } from "./relative-day";
import { arrangeResults, markMatches, toSearchHits } from "./search-results";
import { sharedColors } from "./shared-colors";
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
		expect(groups[0]?.passages).toHaveLength(2);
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

	it("joins people who marked nearly the same words, most people first", () => {
		const sentence = "An evaluation is only as good as its decision";
		const [group] = groupByPage([
			item({ text: "something else" }),
			item({ text: `${sentence}.`, commentCount: 1 }),
			item({ text: sentence, user: bob, commentCount: 2 }),
		]);
		expect(group?.passages).toHaveLength(2);
		expect(group?.passages[0]?.people).toEqual([eve, bob]);
		expect(group?.passages[0]?.commentCount).toBe(3);
		expect(isSamePassage("the", `${sentence} the`)).toBe(false);
	});

	it("puts whoever wrote the comment shown first", () => {
		const comment = { content: "Yes", author: bob };
		const [group] = groupByPage([item({}), item({ user: bob, comment })]);
		expect(group?.passages[0]?.people).toEqual([bob, eve]);
	});

	it("drops a passage repeated under another id", () => {
		expect(groupByPage([item({}), item({})])[0]?.passages).toHaveLength(1);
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

describe("rankPages", () => {
	const DAY = 86_400_000;
	const now = 100 * DAY;
	const page = (url: string, daysAgo: number, ...users: (typeof eve)[]) =>
		users.map((user) => item({ url, user, savedAt: now - daysAgo * DAY }));
	const rank = (...items: StreamItem[][]) => {
		const { lead, recent, earlier } = rankPages(groupByPage(items.flat()), now);
		return [
			lead?.domain,
			recent.map((p) => p.domain),
			earlier.map((p) => p.domain),
		];
	};

	it("leads with the page most friends marked this week", () => {
		expect(
			rank(
				page("https://new.test", 0, eve),
				page("https://both.test", 3, eve, bob),
				page("https://old.test", 30, eve, bob)
			)
		).toEqual(["both.test", ["new.test"], ["old.test"]]);
	});

	it("leads with nothing when no page has two friends", () => {
		expect(
			rank(page("https://a.test", 1, eve), page("https://b.test", 2, bob))
		).toEqual([undefined, ["a.test", "b.test"], []]);
	});

	it("falls back to older pages after a quiet week", () => {
		expect(rank(page("https://old.test", 8, eve, bob))).toEqual([
			undefined,
			[],
			["old.test"],
		]);
	});
});

describe("relativeDay", () => {
	it("counts calendar days, not hours", () => {
		const morning = new Date(2026, 4, 14, 0, 5).getTime();
		const daysAgo = (n: number) => new Date(2026, 4, 14 - n, 23, 50).getTime();
		expect(relativeDay(morning, morning)).toBe("today");
		expect(relativeDay(daysAgo(1), morning)).toBe("yesterday");
		expect(relativeDay(daysAgo(3), morning)).toBe(
			new Date(daysAgo(3)).toLocaleDateString(undefined, { weekday: "long" })
		);
		expect(relativeDay(new Date(2024, 0, 2).getTime(), morning)).toContain(
			"2024"
		);
	});
});

describe("search", () => {
	const row = {
		entityType: "highlight",
		entityId: "1",
		content: "c",
		url: "https://a.test/x",
		userId: "me",
	};
	const passage = (entityId: string, content: string) => ({
		...row,
		entityId,
		content,
	});

	it("drops rows that lead nowhere, and knows the reader's own", () => {
		const hits = toSearchHits(
			[
				row,
				{ ...row, url: null },
				{ ...row, entityType: "bookmark", url: "javascript:1" },
				{ ...row, entityType: "comment", userId: "eve", user: eve },
			],
			"me"
		);
		expect(hits.map(({ isOwn }) => isOwn)).toEqual([true, false]);
	});

	it("lines passages up on the last word typed", () => {
		const hits = toSearchHits(
			[
				passage("1", "Good evaluations  change\ndecisions"),
				passage("2", "A decision needs evaluation"),
			],
			"me"
		);
		const { lines, pages } = arrangeResults(hits, "evaluation decis");
		expect(lines.map((l) => [l.before, l.match, l.after])).toEqual([
			["Good evaluations change ", "decis", "ions"],
			["A ", "decis", "ion needs evaluation"],
		]);
		expect(pages).toEqual([]);
	});

	it("lines up on an earlier word when nothing has the last", () => {
		const hits = toSearchHits(
			[passage("1", "One evaluation"), passage("2", "Another evaluation")],
			"me"
		);
		const { lines } = arrangeResults(hits, "evaluation zebra");
		expect(lines.map(({ match }) => match)).toEqual([
			"evaluation",
			"evaluation",
		]);
	});

	it("gives a passage several people marked one row", () => {
		const words = "An evaluation serves the decision";
		const hits = toSearchHits(
			[
				{ ...passage("1", words), userId: "eve" },
				{ ...passage("2", `${words}.`), userId: "me" },
				passage("3", "No decision yet"),
			],
			"me"
		);
		const { lines, pages } = arrangeResults(hits, "decision");
		expect(lines.map(({ hit, others }) => [hit.id, others])).toEqual([
			["highlight-2", 1],
			["highlight-3", 0],
		]);
		expect(pages).toEqual([]);
	});

	it("says which friends saved a page, but not the reader", () => {
		const saved = { ...row, entityType: "bookmark", content: "Decisions" };
		const hits = toSearchHits(
			[
				{ ...saved, entityId: "1", user: { _id: "me", name: "Me" } },
				{ ...saved, entityId: "2", userId: "eve", user: eve },
			],
			"me"
		);
		expect(arrangeResults(hits, "decis").pages[0]?.savedBy).toEqual(["Eve"]);
	});

	it("shows one passage with its page rather than lined up alone", () => {
		const hits = toSearchHits(
			[
				passage("1", "A decision"),
				{ ...row, entityType: "bookmark", content: "Decisions" },
			],
			"me"
		);
		const { lines, pages } = arrangeResults(hits, "decis");
		expect(lines).toEqual([]);
		expect(pages).toHaveLength(1);
		expect(pages[0]).toMatchObject({ title: "Decisions" });
		expect(pages[0]?.hits).toHaveLength(1);
	});

	it("marks the starts of words, and treats symbols as text", () => {
		const marked = (text: string, ...words: string[]) =>
			markMatches(text, words)
				.map((p) => (p.isMatch ? `[${p.text}]` : p.text))
				.join("");
		expect(marked("Art at heart", "art")).toBe("[Art] at heart");
		expect(marked("C++ (new)", "c++", "(")).toBe("[C++] [(]new)");
		expect(marked("東京都の話", "京都")).toBe("東[京都]の話");
		expect(marked("plain")).toBe("plain");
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
		me: eve,
		pages: [],
		notes: [],
		requests: [],
		hasFriends: false,
		readLater: [],
		readLaterTotal: 0,
		highlights: [],
		curius: { connected: false },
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
		expect(personColor("eve")).toBe(personColor("eve"));
		const ids = Array.from({ length: 12 }, (_, i) => `person-${i}`);
		const colors = personColors(ids);
		expect(new Set(ids.slice(0, 10).map((id) => colors.get(id))).size).toBe(10);
		for (const color of colors.values()) expect(color).toBeWithin(0, 10);
	});

	it("keeps the screen's colors for a group unless two of them match", () => {
		const screen = new Map([
			["a", 3],
			["b", 4],
			["c", 3],
		]);
		expect(sharedColors(["a", "b"], screen)).toBe(screen);
		const own = sharedColors(["a", "c"], screen);
		expect(own.get("a")).not.toBe(own.get("c"));
	});

	it("follows someone from Curius to Gloss", () => {
		expect(personKey({ glossId: "g1", curiusId: "7" })).toBe("g1");
		expect(personKey({ curiusId: "7" })).toBe("curius:7");
		expect(personKey({})).toBeUndefined();
	});
});

describe("initials", () => {
	it("takes the first and last words, or two letters of a single one", () => {
		expect(initials("Ada King Lovelace")).toBe("AL");
		expect(initials("mira")).toBe("MI");
		expect(initials("Ada Lovelace", 1)).toBe("A");
		expect(initials("  ")).toBe("?");
	});

	it("counts what people see as one character", () => {
		expect(initials("Łukasz Żak")).toBe("ŁŻ");
		expect(initials("👩‍🚀 Mira")).toBe("👩‍🚀M");
		expect(initials("美咲")).toBe("美咲");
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
		expect(group?.markers).toHaveLength(2);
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

describe("a removal waiting on Curius", () => {
	it("shows even if the pause was dismissed before", () => {
		const status = (removing: number) => ({
			connected: true,
			sync: { state: "login" as const, waiting: 1, removing, since: 5 },
		});
		const dismissed = curiusNotice(status(0), null)?.dismissKey ?? null;
		expect(curiusNotice(status(0), dismissed)).toBeUndefined();
		expect(curiusNotice(status(1), dismissed)?.text).toContain("still public");
	});
});
