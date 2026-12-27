import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register();

// happy-dom has no Custom Highlight API; a Map of Sets behaves the same for
// everything the painter does.
class FakeHighlight extends Set<Range> {
	priority = 0;
	constructor(...ranges: Range[]) {
		super(ranges);
	}
}
for (const [name, value] of Object.entries({
	Highlight: FakeHighlight,
	CSS: { highlights: new Map<string, FakeHighlight>() },
})) {
	Object.defineProperty(globalThis, name, { value });
}
