import { createTmpConfigDir, mintTestApiKey, spawnCli } from "../fixtures/cli";
import { addBookmark, addHighlight } from "../fixtures/data";
import { expect, test } from "../fixtures/web";

async function run(args: string[], apiKey?: string) {
	const cli = spawnCli(args, { apiKey, configDir: createTmpConfigDir() });
	const code = await cli.waitForExit();
	return { code, stdout: cli.stdout(), stderr: cli.stderr() };
}

test("lists and searches exactly the user's library", async ({ newUser }) => {
	const [ada, ben] = await Promise.all([newUser("Ada"), newUser("Ben")]);
	await addHighlight(ada, "https://example.com/1", "Quokka one", "private");
	await addHighlight(ada, "https://example.com/2", "Quokka two", "public");
	await addBookmark(ada, {
		url: "https://example.com/3",
		title: "Quokka, a guide",
		tags: ["animals"],
	});
	await addHighlight(ben, "https://example.com/4", "Quokka hidden", "private");
	const apiKey = mintTestApiKey(ada.email);
	const json = async (...args: string[]) => {
		const result = await run([...args, "--format", "json"], apiKey);
		expect(result.stderr).toBe("");
		expect(result.code).toBe(0);
		return JSON.parse(result.stdout);
	};

	const [highlights, bookmarks, tags, search, tagged, none] = await Promise.all(
		[
			json("highlights"),
			json("bookmarks"),
			json("tags"),
			json("search", "quokka", "--limit", "50"),
			json("search", "quokka", "--tag", "animals"),
			json("search", "zzzzqqqq"),
		]
	);
	expect(highlights.items).toMatchObject([
		{ text: "Quokka two", visibility: "public" },
		{ text: "Quokka one", visibility: "private" },
	]);
	expect(bookmarks.items).toMatchObject([
		{ title: "Quokka, a guide", tags: [{ name: "animals" }] },
	]);
	expect(tags.tags).toMatchObject([{ name: "animals" }]);
	const found = search.results.map(
		(result: { text?: string; title?: string }) => result.text ?? result.title
	);
	expect(found).toEqual(
		expect.arrayContaining(["Quokka one", "Quokka two", "Quokka, a guide"])
	);
	expect(found).not.toContain("Quokka hidden");
	expect(tagged.results).toMatchObject([{ title: "Quokka, a guide" }]);
	expect(none.results).toEqual([]);
});

test("a limit larger than one page follows the cursor", async ({ newUser }) => {
	const ada = await newUser("Ada");
	const texts = Array.from({ length: 5 }, (_, index) => `Line ${index}`);
	for (const text of texts) {
		await addHighlight(ada, "https://example.com/1", text, "private");
	}
	const apiKey = mintTestApiKey(ada.email);
	const two = await run(["highlights", "--limit", "2", "-f", "json"], apiKey);
	const page = JSON.parse(two.stdout);
	expect(page.items).toHaveLength(2);
	expect(page.nextCursor).toBeTruthy();

	const all = await run(["highlights", "--limit", "50", "-f", "json"], apiKey);
	expect(JSON.parse(all.stdout)).toMatchObject({
		items: texts.toReversed().map((text) => ({ text })),
		nextCursor: null,
	});
});

test("mistakes are reported instead of ignored", async ({ newUser }) => {
	const apiKey = mintTestApiKey((await newUser("Ada")).email);
	const cases: Array<[args: string[], message: RegExp]> = [
		[["search", "x", "--tag", "nope"], /no tag named "nope"/],
		[["search", "x", "--type", "nope"], /Unknown type/],
		[["search", "x", "--after", "nope"], /not a date/],
		[["search", "x", "--format", "nope"], /one of/],
		[["highlights", "--limit", "0"], /positive whole number/],
	];
	await Promise.all(
		cases.map(async ([args, message]) => {
			const { code, stderr } = await run(args, apiKey);
			expect(code).not.toBe(0);
			expect(stderr).toMatch(message);
		})
	);
});

test("a missing or wrong key fails clearly", async () => {
	const [missing, wrong] = await Promise.all([
		run(["highlights"]),
		run(["highlights"], "gloss_sk_not_a_real_key"),
	]);
	expect(missing.code).not.toBe(0);
	expect(missing.stderr).toContain("gloss auth login");
	expect(wrong.code).not.toBe(0);
	expect(wrong.stderr).toMatch(/authentication required/i);
});
