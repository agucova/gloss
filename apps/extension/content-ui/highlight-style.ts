/** Number of `gloss-friend-N` rules in highlight-styles.css. */
const FRIEND_STYLES = 12;

/** A stable highlight style for a person, so they look the same everywhere. */
export function friendStyle(name: string): string {
	let hash = 0;
	for (const character of name) {
		hash = (hash * 31 + (character.codePointAt(0) ?? 0)) % 1_000_003;
	}
	return `friend-${hash % FRIEND_STYLES}`;
}
