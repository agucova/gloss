import type { Person } from "../types";

/**
 * Which Gloss account each Curius person is, by Curius id.
 *
 * Only two things count: the reader's own note that they are the same, and a
 * Curius account its owner has verified on Gloss. Names never do, since that
 * would credit one person with another's words. The reader's note wins.
 */
export function matchCuriusPeople(
	links: readonly { curiusPersonId: string; userId: string }[],
	following: readonly { id: string; name: string; glossUser: Person | null }[],
	friends: readonly (Person | null)[]
): Map<string, Person> {
	const matches = new Map<string, Person>();
	const known = new Map<string, Person>();
	for (const { id, glossUser } of following) {
		if (!glossUser) continue;
		matches.set(id, glossUser);
		known.set(glossUser._id, glossUser);
	}
	for (const friend of friends) {
		if (friend) known.set(friend._id, friend);
	}
	for (const { curiusPersonId, userId } of links) {
		// A noted account we have no details for stays unmatched: with nothing
		// of theirs in the stream, there is nobody to be one with.
		const person = known.get(userId);
		if (person) matches.set(curiusPersonId, person);
		else matches.delete(curiusPersonId);
	}
	return matches;
}
