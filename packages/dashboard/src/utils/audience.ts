/**
 * Who can see something, in the words and order used everywhere. A label names
 * Curius whenever the choice sends something there. See
 * docs/curius-experience.md.
 */

export type Visibility = "public" | "friends" | "private";

export interface Audience {
	id: "private" | "friends" | "friends-curius" | "public" | "public-curius";
	label: string;
	visibility: Visibility;
	toCurius: boolean;
}

/** From fewest readers to most. */
export const AUDIENCES: readonly Audience[] = [
	{ id: "private", label: "Only me", visibility: "private", toCurius: false },
	{
		id: "friends",
		label: "Gloss friends",
		visibility: "friends",
		toCurius: false,
	},
	{
		id: "friends-curius",
		label: "Friends and Curius",
		visibility: "friends",
		toCurius: true,
	},
	{ id: "public", label: "Anyone", visibility: "public", toCurius: false },
	{
		id: "public-curius",
		label: "Anyone, and on Curius",
		visibility: "public",
		toCurius: true,
	},
];

/** The choices to offer, depending on whether saves can go to Curius. */
export function audiencesFor(offersCurius: boolean): Audience[] {
	return AUDIENCES.filter(({ toCurius }) => offersCurius || !toCurius);
}

const BREADTH: readonly Visibility[] = ["private", "friends", "public"];

/** Whether fewer people would see something. Unknown counts as anyone. */
export function isNarrower(
	next: Visibility,
	current: Visibility = "public"
): boolean {
	return BREADTH.indexOf(next) < BREADTH.indexOf(current);
}
