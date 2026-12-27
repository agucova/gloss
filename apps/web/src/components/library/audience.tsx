import type { LucideIcon } from "lucide-react";

import { Check, Globe, Lock, Share2, Users } from "lucide-react";

import { DropdownMenuItem } from "@/components/ui/dropdown-menu";

type Visibility = "private" | "friends" | "public";

export interface Audience {
	label: string;
	icon: LucideIcon;
	visibility: Visibility;
	/** Every label names Curius if the item goes there. */
	toCurius: boolean;
}

const GLOSS_ONLY: Audience[] = [
	{ label: "Only me", icon: Lock, visibility: "private", toCurius: false },
	{
		label: "Gloss friends",
		icon: Users,
		visibility: "friends",
		toCurius: false,
	},
	{ label: "Anyone", icon: Globe, visibility: "public", toCurius: false },
];
const WITH_CURIUS: Audience[] = [
	{
		label: "Friends and Curius",
		icon: Share2,
		visibility: "friends",
		toCurius: true,
	},
	{
		label: "Anyone, and on Curius",
		icon: Share2,
		visibility: "public",
		toCurius: true,
	},
];
/** Each choice that includes Curius directly after its twin without it. */
const ALL = GLOSS_ONLY.flatMap((audience) => [
	audience,
	...WITH_CURIUS.filter((twin) => twin.visibility === audience.visibility),
]);

/** Menu items to choose who can see an item, with the current one marked. */
export function AudienceItems({
	visibility,
	toCurius,
	offersCurius,
	isStillOnCurius,
	onSelect,
}: {
	/** Always sent for one's own items, though its type allows for none. */
	visibility?: Visibility;
	toCurius: boolean;
	offersCurius: boolean;
	/** Said here too, since "Only me" alone would suggest nobody sees it. */
	isStillOnCurius: boolean;
	onSelect: (audience: Audience) => void;
}) {
	const items = (offersCurius ? ALL : GLOSS_ONLY).map((audience) => (
		<DropdownMenuItem key={audience.label} onClick={() => onSelect(audience)}>
			<audience.icon /> {audience.label}
			{audience.visibility === visibility &&
				audience.toCurius === (offersCurius && toCurius) && (
					<Check aria-label="Current" className="ml-auto" />
				)}
		</DropdownMenuItem>
	));
	return (
		<>
			{items}
			{isStillOnCurius && (
				<p className="px-2 py-1 text-xs text-muted-foreground">
					Still on Curius, where anyone can see it
				</p>
			)}
		</>
	);
}
