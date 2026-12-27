const USERNAME_PATTERN = /^[a-z0-9_]+$/;

/**
 * Names that would shadow a route, or let an account pass for Gloss itself.
 * `/u/setup` is a real page, so a user called "setup" would have no profile.
 */
const RESERVED = new Set(
	`about account admin administrator anonymous api app auth blog contact curius
	dashboard deleted edit friends gloss help home install library login logout
	moderator new null official privacy profile read_later root search security
	settings setup signin signup staff support system team terms undefined user
	users welcome`.split(/\s+/)
);

export function normalizeUsername(raw: string): string {
	return raw.trim().toLowerCase();
}

/** Why a normalized username can't be used, or null when it can. */
export function usernameProblem(username: string): string | null {
	if (username.length < 3) return "Username must be at least 3 characters.";
	if (username.length > 20) return "Username must be at most 20 characters.";
	if (!USERNAME_PATTERN.test(username)) {
		return "Username can only contain letters, numbers, and underscores.";
	}
	if (RESERVED.has(username)) return "That username is reserved.";
	return null;
}
