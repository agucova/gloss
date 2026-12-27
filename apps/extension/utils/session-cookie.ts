/**
 * Better-Auth's cross-domain client stores cookies as JSON, keyed by cookie
 * name. This reads the session token out of that record. It is dependency-free
 * because the content script on the web app uses it too.
 */
export function sessionTokenOf(cookieJson: string | null): string | null {
	if (!cookieJson) return null;
	let record: unknown;
	try {
		record = JSON.parse(cookieJson);
	} catch {
		return null;
	}
	if (typeof record !== "object" || record === null) return null;
	for (const [name, cookie] of Object.entries(record)) {
		if (!name.endsWith(".session_token")) continue;
		const { value, expires } = (cookie ?? {}) as {
			value?: unknown;
			expires?: unknown;
		};
		if (typeof value !== "string" || value === "") return null;
		if (typeof expires === "string" && Date.parse(expires) <= Date.now()) {
			return null;
		}
		return value;
	}
	return null;
}
