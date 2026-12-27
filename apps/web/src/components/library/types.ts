import type { api } from "@convex/_generated/api";
import type { FunctionReturnType } from "convex/server";

export type LibraryRow = FunctionReturnType<
	typeof api.library.pages
>["page"][number];
export type OwnHighlight = LibraryRow["highlights"]["items"][number];
export type SavedPage = NonNullable<LibraryRow["bookmark"]>;
export type FriendPassage = NonNullable<LibraryRow["friends"]>;
