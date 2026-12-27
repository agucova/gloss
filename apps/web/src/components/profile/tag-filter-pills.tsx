import type { Doc } from "@convex/_generated/dataModel";

import { cn } from "@gloss/dashboard";
import { Clock, Star } from "lucide-react";

type Tag = Doc<"tags"> & { bookmarkCount: number };

interface TagFilterPillsProps {
	tags: Tag[];
	selectedTagId: string | null;
	onSelectTag: (tagId: string | null) => void;
	isLoading?: boolean;
}

export function TagFilterPills({
	tags,
	selectedTagId,
	onSelectTag,
	isLoading,
}: TagFilterPillsProps) {
	if (isLoading) {
		return (
			<div className="mb-4 flex gap-2">
				{[1, 2, 3].map((i) => (
					<div
						className="h-7 w-16 animate-pulse rounded-full bg-muted"
						key={i}
					/>
				))}
			</div>
		);
	}

	if (tags.length === 0) {
		return null;
	}

	return (
		<div className="relative mb-4">
			{/* Gradient fade at edges */}
			<div className="pointer-events-none absolute top-0 right-0 bottom-0 z-10 w-8 bg-gradient-to-l from-background to-transparent" />

			{/* Scrollable pills container */}
			<div className="-mx-1 flex scrollbar-none gap-2 overflow-x-auto px-1 pb-2">
				{/* "All" pill */}
				<button
					className={cn(
						"shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition-colors",
						selectedTagId === null
							? "bg-foreground text-background"
							: "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
					)}
					aria-pressed={selectedTagId === null}
					onClick={() => onSelectTag(null)}
					type="button"
				>
					All
				</button>

				{/* Tag pills */}
				{tags.map((tag) => (
					<TagPill
						isSelected={selectedTagId === tag._id}
						key={tag._id}
						onClick={() =>
							onSelectTag(selectedTagId === tag._id ? null : tag._id)
						}
						tag={tag}
					/>
				))}
			</div>
		</div>
	);
}

interface TagPillProps {
	tag: Tag;
	isSelected: boolean;
	onClick: () => void;
}

function getSystemTagIcon(tag: Tag, isSelected: boolean) {
	const colorStyle = isSelected ? undefined : (tag.color ?? undefined);

	if (tag.name === "favorites") {
		return (
			<Star
				className="h-3 w-3"
				fill={isSelected ? "currentColor" : (tag.color ?? "currentColor")}
				style={{ color: colorStyle }}
			/>
		);
	}
	if (tag.name === "to-read") {
		return <Clock className="h-3 w-3" style={{ color: colorStyle }} />;
	}
	return null;
}

function TagPill({ tag, isSelected, onClick }: TagPillProps) {
	const tagIcon = tag.isSystem ? (
		getSystemTagIcon(tag, isSelected)
	) : (
		<span
			className="h-2 w-2 shrink-0 rounded-full"
			style={{
				backgroundColor: isSelected
					? "currentColor"
					: (tag.color ?? "currentColor"),
			}}
		/>
	);

	return (
		<button
			className={cn(
				"flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors",
				isSelected
					? "bg-foreground text-background"
					: "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
			)}
			onClick={onClick}
			aria-pressed={isSelected}
			type="button"
		>
			{/* Icon for system tags, colored dot for custom tags */}
			{tagIcon}

			{/* Tag name */}
			<span>{tag.name === "to-read" ? "To Read" : tag.name}</span>

			{/* Bookmark count */}
			<span
				className={cn(
					"tabular-nums",
					isSelected ? "text-background/70" : "text-muted-foreground"
				)}
			>
				{tag.bookmarkCount}
			</span>
		</button>
	);
}
