import type { LucideIcon } from "lucide-react";

import {
	type Audience,
	audiencesFor,
	type Visibility,
} from "@gloss/dashboard/utils/audience";
import { Check, Globe, Lock, Share2, Users } from "lucide-react";

import {
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
} from "@/components/ui/dropdown-menu";

export { type Audience, isNarrower } from "@gloss/dashboard/utils/audience";

/**
 * Who a page is for. One the popup saved by itself is on hold for 30 seconds:
 * private until then, though its owner chose otherwise.
 */
export function intendedVisibility(page: {
	visibility?: Visibility;
	held?: { visibility: Visibility };
}): Visibility | undefined {
	return page.held?.visibility ?? page.visibility;
}

const ICONS: Record<Audience["id"], LucideIcon> = {
	private: Lock,
	friends: Users,
	"friends-curius": Share2,
	public: Globe,
	"public-curius": Share2,
};

/** Menu items to choose who can see an item, with the current one marked. */
export function AudienceItems({
	visibility,
	toCurius,
	offersCurius,
	curiusStatus,
	onSelect,
}: {
	/** Always sent for one's own items, though its type allows for none. */
	visibility?: Visibility;
	toCurius: boolean;
	offersCurius: boolean;
	/** Said here too, since "Only me" alone would suggest nobody sees it. */
	curiusStatus?: string;
	onSelect: (audience: Audience) => void;
}) {
	const items = audiencesFor(offersCurius).map((audience) => {
		const Icon = ICONS[audience.id];
		return (
			<DropdownMenuItem key={audience.id} onClick={() => onSelect(audience)}>
				<Icon /> {audience.label}
				{audience.visibility === visibility &&
					audience.toCurius === (offersCurius && toCurius) && (
						<Check aria-label="Current" className="ml-auto" />
					)}
			</DropdownMenuItem>
		);
	});
	return (
		<DropdownMenuGroup>
			<DropdownMenuLabel className="text-meta font-normal text-soft">
				Who can see it
			</DropdownMenuLabel>
			{items}
			{curiusStatus && (
				<p className="max-w-60 px-2 py-1 text-xs text-muted-foreground">
					{curiusStatus}
				</p>
			)}
		</DropdownMenuGroup>
	);
}
