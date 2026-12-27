/**
 * Paints ranges with the CSS Custom Highlight API.
 *
 * Nothing is inserted into the page: the browser paints registered ranges
 * from `::highlight(name)` rules. A framework that hydrates or re-renders the
 * text therefore sees the DOM it expects, and page CSS has no extra elements
 * to restyle.
 */

const NAME_PREFIX = "gloss-";

/** Higher paints on top where highlights overlap. */
const PRIORITY = new Map([
	["hover", 2],
	["active", 3],
]);

export class Painter {
	private readonly styles = new Set<string>();

	add(style: string, ranges: Range[]): void {
		const name = NAME_PREFIX + style;
		const existing = CSS.highlights.get(name);
		if (existing) {
			for (const range of ranges) existing.add(range);
			return;
		}
		const highlight = new Highlight(...ranges);
		highlight.priority = PRIORITY.get(style) ?? 1;
		CSS.highlights.set(name, highlight);
		this.styles.add(style);
	}

	delete(style: string, ranges: Range[]): void {
		const highlight = CSS.highlights.get(NAME_PREFIX + style);
		for (const range of ranges) highlight?.delete(range);
	}

	clear(style: string): void {
		CSS.highlights.delete(NAME_PREFIX + style);
		this.styles.delete(style);
	}

	clearAll(): void {
		for (const style of this.styles) this.clear(style);
	}
}
