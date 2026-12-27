import type { Doc } from "@convex/_generated/dataModel";

import { cn } from "@gloss/dashboard";
import { useState } from "react";

type Tag = Doc<"tags"> & { bookmarkCount: number };

interface TagFilterPillsProps {
	tags: Tag[];
	selectedTagId: string | null;
	onSelectTag: (tagId: string | null) => void;
	isLoading?: boolean;
}

/** About two rows, before asking for the rest. */
const MAX_TAGS = 12;
const SYSTEM_NAMES: Record<string, string> = {
	favorites: "Favorites",
	"to-read": "To read",
};

export function TagFilterPills({
	tags,
	selectedTagId,
	onSelectTag,
	isLoading,
}: TagFilterPillsProps) {
	const [isOpen, setIsOpen] = useState(false);
	if (isLoading || tags.length === 0) return null;

	const shown = isOpen
		? tags
		: tags.filter(
				({ _id }, index) => index < MAX_TAGS || _id === selectedTagId
			);

	return (
		<fieldset className="mt-4 mb-2">
			<legend className="sr-only">Show pages with a tag</legend>
			<div className="flex flex-wrap gap-2">
				{shown.map((tag) => {
					const isSelected = selectedTagId === tag._id;
					return (
						<button
							aria-pressed={isSelected}
							className={cn(
								"g-tag cursor-pointer hover:bg-rule",
								isSelected && "bg-press text-on-press hover:bg-press"
							)}
							key={tag._id}
							onClick={() => onSelectTag(isSelected ? null : tag._id)}
							type="button"
						>
							<span className="max-w-48 truncate">
								{(tag.isSystem && SYSTEM_NAMES[tag.name]) || tag.name}
							</span>
							<span
								className={cn(
									"text-meta tabular-nums",
									isSelected ? "opacity-80" : "text-soft"
								)}
							>
								{tag.bookmarkCount}
							</span>
						</button>
					);
				})}
				{shown.length < tags.length && (
					<button
						className="g-text-button px-1 text-meta"
						onClick={() => setIsOpen(true)}
						type="button"
					>
						All {tags.length} tags
					</button>
				)}
			</div>
		</fieldset>
	);
}
