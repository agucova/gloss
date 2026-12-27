/**
 * Who will see a page saved from the popup, and whether it goes to Curius.
 * The choices are the ones highlights have. See docs/curius-experience.md.
 */

import type { MessageResponse, UserSettings } from "../../utils/messages";
import type { PageMetadata } from "../../utils/metadata";

import {
	type Audience,
	audiences,
	sendsToCurius,
} from "../../content-ui/audience";

export const FAVORITE = "favorites";
export const READ_LATER = "to-read";

/** Settings to rely on, or null if the server didn't confirm them just now. */
export function confirmedSettings(
	response: MessageResponse<"SYNC_USER_SETTINGS"> | undefined
): UserSettings | null {
	return response && "settings" in response && response.fresh
		? response.settings
		: null;
}

/** The choice that is safe to offer whatever the person's settings are. */
const ONLY_ME = audiences(null).slice(0, 1);

/** The choices where Gloss doesn't check pages, which start at "Only me". */
export function quietPageAudiences(settings: UserSettings | null): Audience[] {
	return settings ? audiences(settings) : ONLY_ME;
}

/** The choices for a page. Empty while we don't know the person's settings. */
export function pageAudiences(settings: UserSettings | null): Audience[] {
	return settings ? audiences(settings) : [];
}

/** The chosen audience, or what the person's settings give. */
export function currentAudience(
	settings: UserSettings | null,
	chosen: string | null
): Audience | null {
	if (!settings) return null;
	const choices = pageAudiences(settings);
	const picked = choices.find(({ id }) => id === chosen);
	if (picked) return picked;
	const visibility = settings.bookmarksVisibility;
	const toCurius = sendsToCurius(settings) && visibility !== "private";
	return (
		choices.find(
			(choice) =>
				choice.visibility === visibility && choice.toCurius === toCurius
		) ?? null
	);
}

/** What a saved page can be changed to. */
export function savedPageAudiences(
	settings: UserSettings | null,
	/** Whether it can go to Curius at all: not imported, not for later. */
	sendable: boolean
): Audience[] {
	return pageAudiences(settings).filter(
		({ toCurius }) => sendable || !toCurius
	);
}

/** When a page was saved, for "Saved ___". */
export function savedWhen(savedAt: number, now = new Date()): string {
	const date = new Date(savedAt);
	if (date.toDateString() === now.toDateString()) return "today";
	return date.toLocaleDateString(undefined, {
		day: "numeric",
		month: "short",
		year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
	});
}

/** What to send to save a page for this audience. */
export function saveRequest(
	page: PageMetadata,
	tags: string[],
	audience: Audience | null,
	hold = false
) {
	return {
		type: "SAVE_BOOKMARK" as const,
		clientId: crypto.randomUUID(),
		url: page.url,
		title: page.title || undefined,
		favicon: page.favicon ?? undefined,
		ogImage: page.ogImage ?? undefined,
		ogDescription: page.ogDescription ?? undefined,
		siteName: page.siteName ?? undefined,
		tags,
		// Exactly what the popup showed, even if the setting has changed since.
		// Without one, the server applies the person's setting.
		visibility: audience?.visibility,
		// Something to read later isn't a recommendation, so it stays in Gloss.
		toCurius: audience?.toCurius === true && !tags.includes(READ_LATER),
		hold: hold || undefined,
	};
}
