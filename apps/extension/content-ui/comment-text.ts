/**
 * Parses the small markdown dialect of notes into tokens.
 *
 * Tokens are rendered as elements, never as an HTML string: notes are written
 * by other people and shown inside arbitrary pages, so there must be no point
 * at which their text is interpreted as markup.
 */

export type TextToken =
	| { type: "text"; text: string }
	| { type: "code"; text: string }
	| { type: "mention"; text: string }
	| { type: "strong" | "em"; children: TextToken[] }
	| { type: "link"; href: string; children: TextToken[] };

/**
 * Schemes a link may use. Relative URLs are refused too, since they would
 * resolve against whatever page the reader happens to be on.
 */
const SAFE_LINK_SCHEMES = new Set(["http:", "https:", "mailto:"]);

export function safeLinkHref(url: string): string | null {
	try {
		const parsed = new URL(url.trim());
		return SAFE_LINK_SCHEMES.has(parsed.protocol) ? parsed.href : null;
	} catch {
		return null;
	}
}

const CODE = "`([^`\\n]+)`";
const LINK = "\\[([^\\]\\n]+)\\]\\(([^()\\s]+)\\)";
const STRONG = "\\*\\*(.+?)\\*\\*";
const EMPHASIS = "\\*([^*\\n]+)\\*";
const URL_TEXT = "https?:\\/\\/[^\\s<>]*[^\\s<>.,;:!?'\")\\]]";

function escapePattern(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function parseCommentText(
	source: string,
	mentionNames: string[] = []
): TextToken[] {
	// Longest first, so "@Ann Lee" is not read as "@Ann" plus " Lee".
	const names = mentionNames
		.toSorted((a, b) => b.length - a.length)
		.map(escapePattern);
	const mention = names.length > 0 ? `|(@(?:${names.join("|")}))` : "|($^)";
	const pattern = new RegExp(
		`${CODE}|${LINK}|${STRONG}|${EMPHASIS}|(${URL_TEXT})${mention}`,
		"g"
	);

	const parse = (text: string): TextToken[] => {
		const tokens: TextToken[] = [];
		let position = 0;
		for (const match of text.matchAll(pattern)) {
			const [whole, code, label, target, strong, emphasis, url, name] = match;
			const token = ((): TextToken => {
				if (code) return { type: "code", text: code };
				if (strong) return { type: "strong", children: parse(strong) };
				if (emphasis) return { type: "em", children: parse(emphasis) };
				if (name) return { type: "mention", text: name };
				const href = safeLinkHref(target ?? url ?? "");
				if (!href) return { type: "text", text: whole };
				const children: TextToken[] = [
					{ type: "text", text: label ?? url ?? whole },
				];
				return { type: "link", href, children };
			})();
			if (match.index > position) {
				tokens.push({ type: "text", text: text.slice(position, match.index) });
			}
			tokens.push(token);
			position = match.index + whole.length;
		}
		if (position < text.length) {
			tokens.push({ type: "text", text: text.slice(position) });
		}
		return tokens;
	};
	return parse(source);
}

/** The IDs of people still mentioned by name in a note. */
export function collectMentions<T extends string>(
	text: string,
	picked: ReadonlyMap<string, T>
): T[] {
	return [...picked]
		.filter(([name]) => text.includes(`@${name}`))
		.map(([, id]) => id);
}
