/**
 * Highlights by the people someone follows on Curius, shown on pages next to
 * native Gloss highlights.
 */
export interface BridgeHighlight {
	externalId: string;
	text: string;
	selector: {
		quote: {
			type: "TextQuoteSelector";
			exact: string;
			prefix: string;
			suffix: string;
		};
	};
	url: string;
	user: { curiusUserId: string; name: string; handle?: string };
	source: "curius";
}

/** Give a highlight from the server the form that pages anchor by. */
export function toBridgeHighlight(
	url: string,
	highlight: {
		externalId: string;
		text: string;
		contextBefore?: string;
		author: { id: string; name: string; handle?: string };
	}
): BridgeHighlight {
	const { externalId, text, contextBefore = "", author } = highlight;
	return {
		externalId,
		text,
		// Curius keeps no text after a highlight.
		selector: {
			quote: {
				type: "TextQuoteSelector",
				exact: text,
				prefix: contextBefore,
				suffix: "",
			},
		},
		url,
		user: { curiusUserId: author.id, name: author.name, handle: author.handle },
		source: "curius",
	};
}
