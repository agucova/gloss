import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";

import type { CuriusFields } from "@/components/cards/utils";

import type { Audience } from "./audience";

import { isNarrower } from "./audience";

/** What Gloss can do on the viewer's Curius account right now. */
export interface CuriusAccess {
	/** New saves go there, so audiences that include Curius are offered. */
	sends: boolean;
	/** Gloss may take back what it put there, even with sending turned off. */
	removes: boolean;
	sync: "ok" | "login" | "trouble";
}

const NO_ACCESS: CuriusAccess = { sends: false, removes: false, sync: "ok" };

export function useCuriusAccess(): CuriusAccess {
	const settings = useQuery(api.users.getSettings);
	if (!settings?.curiusSync || !settings.savingToCurius) return NO_ACCESS;
	return {
		sends: settings.sendNewSaves === true,
		removes: true,
		sync: settings.curiusSync,
	};
}

/** Whether Gloss made the copy on Curius and can still be asked to remove it. */
export function canRemoveCopy(item: CuriusFields, { removes }: CuriusAccess) {
	return (
		removes &&
		item.curius?.state === "sent" &&
		item.curius.createdByGloss &&
		!item.curius.removing
	);
}

/**
 * Whether a change of audience should mention the copy on Curius: it leaves
 * Curius out, and the person is hiding the item, or was sending it there.
 */
export function leavesCopyBehind(
	item: CuriusFields & { visibility?: Audience["visibility"] },
	next: Audience
): boolean {
	return (
		item.curius?.state === "sent" &&
		!item.curius.removing &&
		!next.toCurius &&
		(item.toCurius === true || isNarrower(next.visibility, item.visibility))
	);
}

/** A copy stays public until Curius confirms, so never say it is gone. */
function removalStatus(sync: CuriusAccess["sync"], it = "it"): string {
	switch (sync) {
		case "ok":
			return `Removing ${it} from Curius`;
		case "login":
			return `Still public on Curius. Log in and we'll remove ${it}.`;
		case "trouble":
			return `Still public on Curius. We'll remove ${it} as soon as we can.`;
	}
}

/**
 * Where an item stands on Curius, when its audience here doesn't say so: it is
 * being removed, or a public copy outlived the choice to send it.
 */
export function copyStatus(
	item: CuriusFields,
	{ sync }: CuriusAccess
): string | undefined {
	if (item.curius?.state !== "sent") return undefined;
	if (item.curius.removing) return removalStatus(sync);
	return item.toCurius ? undefined : "Still on Curius";
}

/** Deleting a highlight takes its copy on Curius along, if Gloss made it. */
export function highlightDeleteLabel(
	item: CuriusFields,
	access: CuriusAccess
): string {
	return canRemoveCopy(item, access)
		? "Delete from Gloss and Curius"
		: "Delete";
}

export const STILL_THERE = "Deleted from Gloss. It's still on Curius.";
export const STILL_THERE_WITH_HIGHLIGHTS =
	"Deleted from Gloss. It's still on Curius, with your highlights.";

/**
 * What to say as soon as something is deleted. A page Gloss could remove from
 * Curius is only spoken of afterwards, when the server knows if it may go.
 */
export function deletedMessage(
	kind: "bookmark" | "highlight",
	item: CuriusFields,
	access: CuriusAccess
): string {
	const isRemovable = canRemoveCopy(item, access);
	if (item.curius?.removing || (isRemovable && kind === "highlight")) {
		const status = removalStatus(access.sync);
		return `Deleted from Gloss. ${status.replace(/\.?$/, ".")}`;
	}
	if (
		!isRemovable &&
		(item.curius?.state === "sent" || item.importSource === "curius")
	) {
		return STILL_THERE;
	}
	return kind === "bookmark" ? "Page deleted." : "Highlight deleted.";
}

/** Deleting a page alone, whose highlights stay in Gloss. */
export function pageRemovedMessage(
	page: CuriusFields,
	total: number,
	access: CuriusAccess
): string {
	const kept = `Page removed. Its ${total === 1 ? "highlight is" : `${total} highlights are`} kept.`;
	if (page.curius?.removing) {
		return `${kept} ${removalStatus(access.sync).replace(/\.?$/, ".")}`;
	}
	const stays =
		!canRemoveCopy(page, access) &&
		(page.curius?.state === "sent" || page.importSource === "curius");
	return stays ? `${kept} It's still on Curius.` : kept;
}

/** Names Curius whenever Gloss will take some of them off it. */
export function deleteHighlightsLabel(
	highlights: CuriusFields[],
	access: CuriusAccess
): string {
	const them = highlights.length === 1 ? "it" : "them";
	return highlights.some((highlight) => canRemoveCopy(highlight, access))
		? `Delete ${them} from Gloss and Curius`
		: `Delete ${them} too`;
}

export function deletedWithHighlightsMessage(
	highlights: CuriusFields[],
	access: CuriusAccess
): string {
	const total = highlights.length;
	const parts = [
		`Deleted the page and its ${total === 1 ? "highlight" : `${total} highlights`}.`,
	];
	const going = highlights.filter(
		(highlight) =>
			highlight.curius?.removing || canRemoveCopy(highlight, access)
	).length;
	const staying =
		highlights.filter(
			({ curius, importSource }) =>
				curius?.state === "sent" || importSource === "curius"
		).length - going;
	if (going > 0) {
		const them = total === 1 ? "it" : "the highlights";
		parts.push(removalStatus(access.sync, them).replace(/\.?$/, "."));
	}
	if (staying > 0) {
		parts.push(
			staying === total
				? `${total === 1 ? "It's" : "The highlights are"} still on Curius.`
				: `${staying} ${staying === 1 ? "stays" : "stay"} on Curius.`
		);
	}
	return parts.join(" ");
}
