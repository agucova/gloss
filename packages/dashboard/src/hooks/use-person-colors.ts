import { createContext, useContext } from "react";

import { type PersonColors, sharedColors } from "../utils/shared-colors";

/** Everyone on the screen, so two people beside each other don't match. */
export const PersonColorsContext = createContext<PersonColors>(new Map());

/** Colors for people shown together, the same as elsewhere on the screen. */
export function usePersonColors(ids: readonly string[]): PersonColors {
	return sharedColors(ids, useContext(PersonColorsContext));
}
