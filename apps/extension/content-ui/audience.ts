/**
 * Who can see a highlight, including whether it is saved to Curius as well.
 * See docs/curius-experience.md. Anything missing from the server's answers
 * counts as "not sent".
 */

import {
	type Audience,
	audiencesFor,
	type Visibility,
} from "@gloss/dashboard/utils/audience";

import type { Highlight, UserSettings } from "../utils/messages";

export type { Audience, Visibility };

/** What the server says about a highlight and Curius. */
export type CuriusCopy = Partial<Pick<Highlight, "toCurius" | "curius">>;

export function sendsToCurius(settings: UserSettings | null): boolean {
	return settings?.savingToCurius === true && settings.sendNewSaves === true;
}

/** The choices on offer, from fewest readers to most. */
export function audiences(settings: UserSettings | null): Audience[] {
	return audiencesFor(sendsToCurius(settings));
}

/** ID of the audience a highlight has now. */
export function audienceOf(
	visibility: Visibility,
	copy: CuriusCopy,
	settings: UserSettings | null
): string {
	const current = audiences(settings).find(
		(audience) =>
			audience.visibility === visibility &&
			audience.toCurius === (copy.toCurius ?? false)
	);
	// With sending off, only the audience in Gloss is left to show.
	return current?.id ?? visibility;
}

/** Who will see a new highlight, unless the person picks someone else. */
export function defaultAudience(
	settings: UserSettings | null,
	isPrivateWindow: boolean
): Audience {
	const visibility = isPrivateWindow
		? "private"
		: (settings?.highlightsVisibility ?? "friends");
	const offered = audiences(settings).filter(
		(audience) => audience.visibility === visibility
	);
	// Where Curius is among the choices, new saves go there too.
	const chosen = offered.find(({ toCurius }) => toCurius) ?? offered[0];
	if (!chosen) throw new Error(`No audience is ${visibility}`);
	return chosen;
}

/**
 * Whether Gloss can take this copy off Curius. That needs a connection, not
 * that new saves are sent: someone may stop sending because they regret it.
 */
export function canRemoveCopy(
	{ curius }: CuriusCopy,
	settings: UserSettings | null
): boolean {
	return (
		settings?.savingToCurius === true &&
		// Null means not connected. Missing means nobody knows right now.
		settings.curiusSync !== null &&
		settings.curiusSync !== undefined &&
		curius?.state === "sent" &&
		curius.createdByGloss
	);
}

export type CopyStatus =
	| "waiting"
	| "sent"
	| "left-behind"
	| "removing"
	| "removing-later"
	| "removing-after-login"
	| null;

/** What to say about Curius in a highlight's details. */
export function copyStatus(
	visibility: Visibility,
	{ toCurius, curius }: CuriusCopy,
	settings: UserSettings | null
): CopyStatus {
	if (curius?.state === "waiting") return "waiting";
	if (curius?.state !== "sent") return null;
	if (curius.removing) {
		const sync = settings?.curiusSync;
		if (sync === "ok") return "removing";
		return sync === "login" ? "removing-after-login" : "removing-later";
	}
	return toCurius && visibility !== "private" ? "sent" : "left-behind";
}

/** Whether a copy may well be removable, but nobody can tell right now. */
export function isCopyUnclear(
	{ curius }: CuriusCopy,
	settings: UserSettings | null
): boolean {
	return (
		curius?.state === "sent" &&
		curius.createdByGloss &&
		settings?.curiusSync === undefined
	);
}

/** What to say after deleting a highlight from Gloss, if Curius had it too. */
export function afterDeleting(
	copy: CuriusCopy,
	settings: UserSettings | null
): string | null {
	if (copy.curius?.state !== "sent") return null;
	if (canRemoveCopy(copy, settings)) {
		return settings?.curiusSync === "ok"
			? "Deleted from Gloss. Removing it from Curius."
			: "Deleted from Gloss. We'll remove it from Curius as soon as we can.";
	}
	return isCopyUnclear(copy, settings)
		? "Deleted from Gloss. It may still be on Curius."
		: "Deleted from Gloss. It's still on Curius.";
}
