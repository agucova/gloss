import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

import { isAppRoute } from "../worker";

describe("isAppRoute", () => {
	it("knows every route the router defines", () => {
		const tree = readFileSync(
			new URL("../routeTree.gen.ts", import.meta.url),
			"utf8"
		);
		const block = tree.match(/interface FileRoutesByFullPath \{([^}]*)\}/)?.[1];
		const paths = [...(block ?? "").matchAll(/'([^']+)'/g)].map((m) =>
			(m[1] ?? "").replace("$username", "ada")
		);
		expect(paths.length).toBeGreaterThan(5);
		expect(paths.filter((path) => !isAppRoute(path))).toEqual([]);
	});

	it("treats anything else as missing", () => {
		expect(isAppRoute("/library/")).toBe(true);
		expect(isAppRoute("/wp-admin")).toBe(false);
		expect(isAppRoute("/u/ada/extra")).toBe(false);
		expect(isAppRoute("/assets/gone.js")).toBe(false);
	});
});
