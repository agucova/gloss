import { personColors } from "./person-color";

export type PersonColors = ReadonlyMap<string | undefined, number>;

/**
 * The screen's colors for these people. With more than ten on the screen, some
 * share a color, and if they are also in this group it gets its own.
 */
export function sharedColors(
	ids: readonly string[],
	screen: PersonColors
): PersonColors {
	const used = ids.map((id) => screen.get(id));
	const isDistinct =
		!used.includes(undefined) && new Set(used).size === new Set(ids).size;
	return isDistinct ? screen : personColors(ids);
}
