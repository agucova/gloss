import { afterEach, describe as suite, expect, it } from "bun:test";

import { anchor } from "../anchor";
import { describe } from "../describe";
import { TextIndex } from "../text-index";
import { DescribeError, fromCuriusPosition } from "../types";
import { quote, rangeOf, setDOM } from "./dom";

const find = (
	selector: Parameters<typeof anchor>[0],
	options?: Parameters<typeof anchor>[2]
) => anchor(selector, new TextIndex(document.body), options);

afterEach(() => {
	document.body.innerHTML = "";
});

suite("describe then anchor", () => {
	it.each([
		["plain text", "<p>The quick brown fox jumps.</p>", "quick", "fox"],
		[
			"nested markup",
			"<p>The <b>quick <i>brown</i></b> fox jumps.</p>",
			"quick",
			"fox",
		],
		["paragraphs", "<p>First one.</p>\n\t<p>Second one.</p>", "one", "Second"],
		["lists", "<ul><li>Alpha</li>\n<li>Beta</li></ul>", "Alpha", "Beta"],
		[
			"tables",
			"<table><tr><td>Cell A</td><td>Cell B</td></tr></table>",
			"Cell A",
			"Cell B",
		],
		["code", "<pre><code>a = 1\n  b = 2</code></pre>", "a = 1", "b = 2"],
		["emoji", "<p>Ship 🚀 it — “now”.</p>", "🚀", "now"],
	])("round-trips %s", (_name, html, start, end) => {
		setDOM(html);
		const range = rangeOf(start, end);
		const match = find(describe(range));
		expect(match?.method).toBe("position");
		expect(match?.confidence).toBe(1);
		expect(match?.range.toString()).toBe(range.toString());
	});

	it("leaves out whitespace a triple-click spills into", () => {
		setDOM("<p id='a'>  A whole paragraph.  </p>\n\n<p id='b'>Next.</p>");
		const range = document.createRange();
		range.setStart(document.querySelector("#a")!, 0);
		range.setEnd(document.querySelector("#b")!, 0);
		expect(describe(range).quote.exact).toBe("A whole paragraph.");
	});

	it("refuses a range with no text", () => {
		setDOM("<p>Text</p><p>   </p>");
		const range = document.createRange();
		range.selectNodeContents(document.querySelectorAll("p")[1]!);
		expect(() => describe(range)).toThrow(DescribeError);
	});

	it("ignores scripts, styles and form fields", () => {
		setDOM(
			"<p>Before</p><script>let hidden</script><style>p{}</style><textarea>draft</textarea><p>after</p>"
		);
		expect(new TextIndex(document.body).folded).toBe("Beforeafter");
	});

	it("reads text inside open shadow trees", () => {
		setDOM("<p>Light text.</p><div id='host'></div>");
		const root = document
			.querySelector("#host")!
			.attachShadow({ mode: "open" });
		root.innerHTML = "<p>Shadow text here.</p>";
		const match = find(quote("Shadow text"));
		expect(match?.range.toString()).toBe("Shadow text");
		expect(match?.range.startContainer.getRootNode()).toBe(root);
	});
});

suite("text that moved or was re-typeset", () => {
	it("follows text when content is inserted above it", () => {
		setDOM("<p>Alpha beta gamma delta.</p>");
		const selector = describe(rangeOf("beta gamma"));
		setDOM(
			"<div>A banner.</div><section><p>Alpha beta gamma delta.</p></section>"
		);
		const match = find(selector, { strict: true });
		expect(match?.method).toBe("quote");
		expect(match?.range.toString()).toBe("beta gamma");
	});

	it("matches across paragraph breaks, typographic quotes and soft hyphens", () => {
		setDOM(
			"<p>She said “it’s un\u00ADbelieva\u00ADble”.</p><p>Then\u00A0left.</p>"
		);
		const match = find(quote(`said "it's unbelievable".\n\nThen left`));
		expect(match?.range.toString()).toStartWith("said “it’s");
		expect(match?.range.toString()).toEndWith("left");
	});

	it("finds lightly edited text", () => {
		setDOM("<p>The committee has approved the revised proposal.</p>");
		const match = find(quote("The committee approved the revised proposals"));
		expect(match?.method).toBe("fuzzy");
		expect(match?.range.toString()).toContain("approved the revised proposal");
	});

	it("finds a long quote with a sentence inserted into it", () => {
		const head =
			"The opening sentence of this passage makes one careful claim.";
		const middle = "Its second sentence supports that claim with an example.";
		const tail = "The closing sentence restates the claim for good measure.";
		setDOM(
			`<p>Intro. ${head} ${middle} An editor added this. ${tail} Outro.</p>`
		);
		const match = find(quote(`${head} ${middle} ${tail}`));
		expect(match?.range.toString()).toStartWith("The opening");
		expect(match?.range.toString()).toEndWith("good measure.");
	});
});

suite("choosing the right occurrence", () => {
	it("uses context", () => {
		setDOM("<p>Alpha tag: cat. Beta tag: cat. Gamma tag: cat.</p>");
		const match = find(quote("cat", "Beta tag: ", ". Gamma"));
		const before = document.createRange();
		before.setStart(document.body, 0);
		before.setEnd(match!.range.startContainer, match!.range.startOffset);
		expect(before.toString()).toEndWith("Beta tag: ");
	});

	it("uses position when context is identical", () => {
		setDOM("<p>Same line.</p><p>Same line.</p><p>Same line.</p>");
		const selector = describe(rangeOf("Same line."));
		selector.position!.start = 22;
		selector.quote.prefix = "";
		selector.quote.suffix = "";
		const match = find(selector);
		expect(match?.range.startContainer.parentElement).toBe(
			document.querySelectorAll("p")[2]!
		);
	});

	it("waits, when strict, rather than settle for a copy in the navigation", () => {
		setDOM("<nav>The most important century</nav><main></main>");
		const selector = quote(
			"The most important century",
			"argue that this is ",
			" for humanity"
		);
		expect(find(selector, { strict: true })).toBeNull();
		expect(find(selector)?.range.toString()).toBe("The most important century");
	});

	it("does not place a short quote whose surroundings are gone", () => {
		setDOM("<p>An unrelated page that also says AI somewhere.</p>");
		expect(find(quote("AI", "progress in ", " safety research"))).toBeNull();
	});

	it("without context, places repeated passages but not common phrases", () => {
		const passage = "<p>In short, a sentence worth repeating.</p>";
		setDOM(passage + passage);
		const match = find(quote("a sentence worth repeating"));
		expect(match?.range.startContainer.parentElement).toBe(
			document.querySelector("p")
		);
		expect(find(quote("In short"))).toBeNull();
	});

	it("does not approximate short quotes", () => {
		setDOM("<p>The cot sat on the mat.</p>");
		expect(find(quote("the cat"))).toBeNull();
	});
});

it("returns null for text that is not on the page", () => {
	setDOM("<p>Completely different content on this page.</p>");
	expect(find(quote("A sentence nobody ever wrote here"))).toBeNull();
	expect(find(quote("   "))).toBeNull();
});

it("anchors a Curius highlight", () => {
	setDOM("<p>The quick brown fox jumps over the lazy dog.</p>");
	const match = find({
		quote: fromCuriusPosition({
			rawHighlight: "brown fox",
			leftContext: "The quick ",
			rightContext: " jumps over",
		}),
	});
	expect(match?.range.toString()).toBe("brown fox");
});
