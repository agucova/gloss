/**
 * Who can see a highlight, including whether it is saved to Curius as well.
 * See docs/curius-experience.md. Anything missing from the server's answers
 * counts as "not sent".
 */

import type { Highlight, UserSettings } from "../utils/messages";

export type Visibility = "public" | "friends" | "private";

/** What the server says about a highlight and Curius. */
export type CuriusCopy = Partial<Pick<Highlight, "toCurius" | "curius">>;

export interface Audience {
	id: string;
	label: string;
	visibility: Visibility;
	toCurius: boolean;
}

export function sendsToCurius(settings: UserSettings | null): boolean {
	return settings?.savingToCurius === true && settings.sendNewSaves === true;
}

const IN_GLOSS: Audience[] = [
	{ id: "private", label: "Only me", visibility: "private", toCurius: false },
	{
		id: "friends",
		label: "Gloss friends",
		visibility: "friends",
		toCurius: false,
	},
	{ id: "public", label: "Anyone", visibility: "public", toCurius: false },
];

/** A label names Curius whenever the choice sends something there. */
const WITH_CURIUS: Audience[] = [
	{
		id: "friends-curius",
		label: "Friends and Curius",
		visibility: "friends",
		toCurius: true,
	},
	{
		id: "public-curius",
		label: "Anyone, and on Curius",
		visibility: "public",
		toCurius: true,
	},
];

const BREADTH: Visibility[] = ["private", "friends", "public"];

/** The choices on offer, from fewest readers to most. */
export function audiences(settings: UserSettings | null): Audience[] {
	if (!sendsToCurius(settings)) return IN_GLOSS;
	return BREADTH.flatMap((visibility) =>
		[...IN_GLOSS, ...WITH_CURIUS].filter(
			(audience) => audience.visibility === visibility
		)
	);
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

/** Whether new highlights go to Curius, given the person's usual audience. */
export function sendsByDefault(settings: UserSettings | null): boolean {
	return (
		sendsToCurius(settings) && settings?.highlightsVisibility !== "private"
	);
}

/** Whether deleting in Gloss can also delete the copy on Curius. */
export function canRemoveCopy(
	copy: CuriusCopy,
	settings: UserSettings | null
): boolean {
	return (
		sendsToCurius(settings) &&
		copy.curius?.state === "sent" &&
		copy.curius.createdByGloss
	);
}

export type CopyStatus = "waiting" | "sent" | "left-behind" | null;

/** What to say about Curius in a highlight's details. */
export function copyStatus(
	visibility: Visibility,
	{ toCurius, curius }: CuriusCopy
): CopyStatus {
	if (curius?.state === "waiting") return "waiting";
	if (curius?.state !== "sent") return null;
	return toCurius && visibility !== "private" ? "sent" : "left-behind";
}
