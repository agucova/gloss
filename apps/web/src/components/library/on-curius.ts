import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";

import type { CuriusFields } from "@/components/cards/utils";

/** Whether new saves go to Curius, so Gloss may also remove its copies. */
export function useSavesToCurius(): boolean {
	const status = useQuery(api.curius.getConnectionStatus);
	return (
		status?.connected === true &&
		status.savingToCurius &&
		status.sendNewSaves === true
	);
}

/** Deleting here deletes there too: only for copies that Gloss made. */
export function canRemoveCopy(item: CuriusFields, savesToCurius: boolean) {
	return (
		savesToCurius && item.curius?.state === "sent" && item.curius.createdByGloss
	);
}

export function deleteLabel(item: CuriusFields, savesToCurius: boolean) {
	return canRemoveCopy(item, savesToCurius)
		? "Delete from Gloss and Curius"
		: "Delete";
}

export function deletedMessage(
	kind: "bookmark" | "highlight",
	item: CuriusFields,
	savesToCurius: boolean
): string {
	if (canRemoveCopy(item, savesToCurius)) {
		return "Deleted from Gloss and Curius";
	}
	if (item.curius?.state === "sent" || item.importSource === "curius") {
		return "Deleted from Gloss. It's still on Curius.";
	}
	return kind === "bookmark" ? "Bookmark deleted" : "Highlight deleted";
}
