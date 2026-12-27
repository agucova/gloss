import type { Id } from "@convex/_generated/dataModel";

import { api } from "@convex/_generated/api";
import { cn } from "@gloss/dashboard";
import { audiencesFor } from "@gloss/dashboard/utils/audience";
import { useMutation } from "convex/react";
import {
	Bookmark,
	Check,
	Highlighter,
	MoreHorizontal,
	SquareCheck,
	Star,
	Tag,
	Trash2,
} from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { toast } from "sonner";

import type { CuriusFields } from "@/components/cards/utils";

import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { errorMessage } from "@/lib/errors";

import type { Audience } from "./audience";
import type { LibraryRow, SavedPage } from "./types";

import { AudienceItems, intendedVisibility } from "./audience";
import {
	canRemoveCopy,
	copyStatus,
	highlightDeleteLabel,
	leavesCopyBehind,
	useCuriusAccess,
} from "./on-curius";
import { deleteHighlight, deletePage } from "./pending-deletes";
import { offerRemoval, pointToCurius } from "./remove-copy";
import { TagEditor } from "./tag-editor";

/** Hidden until hover where hovering exists; always visible on touch. */
const QUIET =
	"g-icon-button pointer-fine:not-group-hover:not-group-focus-within:not-aria-expanded:opacity-0";

async function run(action: () => Promise<unknown>) {
	try {
		await action();
		return true;
	} catch (error) {
		toast.error(errorMessage(error, "That didn't save. Please try again."));
		return false;
	}
}

interface HighlightsToggle {
	isOpen: boolean;
	onOpenChange: (isOpen: boolean) => void;
}

function HighlightsItem({
	total,
	isOpen,
	onOpenChange,
}: HighlightsToggle & { total: number }) {
	if (total === 0) return null;
	const noun = total === 1 ? "highlight" : "highlights";
	return (
		<DropdownMenuItem onClick={() => onOpenChange(!isOpen)}>
			<Highlighter /> {isOpen ? "Hide" : "Show"} {noun}
		</DropdownMenuItem>
	);
}

interface BookmarkActionsProps extends HighlightsToggle {
	bookmark: SavedPage;
	highlights: LibraryRow["highlights"];
	list: "/library" | "/read-later";
	isSelected: boolean;
	onSelect: () => void;
}

export function BookmarkActions({
	bookmark,
	highlights,
	list,
	isSelected,
	onSelect,
	...toggle
}: BookmarkActionsProps) {
	const [editingTags, setEditingTags] = useState(false);
	const menuRef = useRef<HTMLButtonElement>(null);
	const toggleReadLater = useMutation(api.bookmarks.toggleReadLater);
	const toggleFavorite = useMutation(api.bookmarks.toggleFavorite);
	const update = useMutation(api.bookmarks.update);
	const access = useCuriusAccess();

	const { tags } = bookmark;
	const isToRead = tags.some((tag) => tag.name === "to-read");
	const isFavorite = tags.some((tag) => tag.name === "favorites");
	const isReadingList = list === "/read-later";
	const readLaterLabel = isReadingList ? "Mark as read" : "Read later";

	async function setAudience(audience: Audience) {
		const { visibility, toCurius } = audience;
		const isSaved = await run(() =>
			update({ id: bookmark._id, visibility, toCurius })
		);
		if (!isSaved || !leavesCopyBehind(bookmark, audience)) return;
		if (canRemoveCopy(bookmark, access)) {
			offerRemoval("This is still on Curius.", { bookmarkId: bookmark._id });
		} else {
			pointToCurius();
		}
	}

	async function changeReadLater() {
		const toggle = () => toggleReadLater({ id: bookmark._id });
		if (!(await run(toggle))) return;
		// The filled icon says it was added. A row that leaves needs a way back.
		if (isReadingList) {
			toast("Marked as read", {
				action: { label: "Undo", onClick: () => void run(toggle) },
			});
		}
	}

	return (
		<>
			<button
				aria-label={readLaterLabel}
				aria-pressed={isReadingList ? undefined : isToRead}
				className={cn(isToRead && !isReadingList ? "g-icon-button" : QUIET)}
				data-key="r"
				onClick={() => void changeReadLater()}
				title={readLaterLabel}
				type="button"
			>
				{isReadingList ? (
					<Check aria-hidden="true" className="size-4.5" />
				) : (
					<Bookmark aria-hidden="true" className="size-4" />
				)}
			</button>
			<DropdownMenu>
				<DropdownMenuTrigger
					aria-label="More"
					className={QUIET}
					ref={menuRef}
					title="More"
				>
					<MoreHorizontal aria-hidden="true" className="size-4.5" />
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end">
					<HighlightsItem {...toggle} total={highlights.total} />
					<DropdownMenuItem onClick={() => setEditingTags(true)}>
						<Tag /> Edit tags
					</DropdownMenuItem>
					<DropdownMenuItem
						onClick={() => run(() => toggleFavorite({ id: bookmark._id }))}
					>
						<Star className={cn(isFavorite && "fill-current")} />
						{isFavorite ? "Remove from favorites" : "Add to favorites"}
					</DropdownMenuItem>
					<DropdownMenuItem onClick={onSelect}>
						<SquareCheck /> {isSelected ? "Deselect" : "Select"}
					</DropdownMenuItem>
					<DropdownMenuSeparator />
					<AudienceItems
						// Pages to read later never go to Curius.
						offersCurius={
							access.sends && bookmark.importSource !== "curius" && !isToRead
						}
						curiusStatus={copyStatus(bookmark, access)}
						onSelect={(audience) => void setAudience(audience)}
						toCurius={bookmark.toCurius === true}
						visibility={intendedVisibility(bookmark)}
					/>
					<DropdownMenuSeparator />
					<DropdownMenuItem
						onClick={() => void deletePage(bookmark, highlights, access)}
						variant="destructive"
					>
						<Trash2 /> Delete
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
			<TagEditor
				anchor={menuRef}
				bookmarkId={bookmark._id}
				onOpenChange={setEditingTags}
				open={editingTags}
				tags={tags}
			/>
		</>
	);
}

/** For a page that was highlighted but never saved. */
export function UnsavedActions({
	row,
	...highlights
}: HighlightsToggle & { row: LibraryRow }) {
	const create = useMutation(api.bookmarks.create);

	async function save() {
		try {
			const { visibility } = await create({
				url: row.url,
				title: row.title,
				favicon: row.favicon,
			});
			const audience = audiencesFor(false).find(
				(option) => option.visibility === visibility
			);
			toast(`Saved. ${audience?.label ?? ""}`.trim());
		} catch (error) {
			toast.error(errorMessage(error, "Couldn't save this page."));
		}
	}

	const saveItem = (
		<DropdownMenuItem onClick={() => void save()}>
			<Bookmark /> Save this page
		</DropdownMenuItem>
	);
	// A single highlight is all there is to act on, so there's no need to open it.
	const [only] = row.highlights.items;
	if (only && row.highlights.total === 1 && !highlights.isOpen) {
		return <HighlightActions highlight={only}>{saveItem}</HighlightActions>;
	}

	return (
		<DropdownMenu>
			<DropdownMenuTrigger aria-label="More" className={QUIET} title="More">
				<MoreHorizontal aria-hidden="true" className="size-4.5" />
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end">
				<HighlightsItem {...highlights} total={row.highlights.total} />
				{saveItem}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

interface HighlightActionsProps {
	highlight: CuriusFields & {
		_id: Id<"highlights">;
		visibility: Audience["visibility"];
	};
	/** Menu items to put first. */
	children?: ReactNode;
}

export function HighlightActions({
	highlight,
	children,
}: HighlightActionsProps) {
	const update = useMutation(api.highlights.update);
	const access = useCuriusAccess();
	async function setAudience(audience: Audience) {
		const { visibility, toCurius } = audience;
		try {
			await update({ id: highlight._id, visibility, toCurius });
		} catch (error) {
			toast.error(
				errorMessage(
					error,
					"Couldn't change who can see that. Please try again."
				)
			);
			return;
		}
		if (!leavesCopyBehind(highlight, audience)) return;
		if (canRemoveCopy(highlight, access)) {
			offerRemoval("This is still on Curius.", {
				highlightId: highlight._id,
			});
		} else {
			pointToCurius();
		}
	}

	return (
		<DropdownMenu>
			<DropdownMenuTrigger
				aria-label="Highlight actions"
				className={QUIET}
				title="Highlight actions"
			>
				<MoreHorizontal aria-hidden="true" className="size-4.5" />
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end">
				{children && (
					<>
						{children}
						<DropdownMenuSeparator />
					</>
				)}
				<AudienceItems
					offersCurius={access.sends && highlight.importSource !== "curius"}
					onSelect={(audience) => void setAudience(audience)}
					curiusStatus={copyStatus(highlight, access)}
					toCurius={highlight.toCurius === true}
					visibility={highlight.visibility}
				/>
				<DropdownMenuSeparator />
				<DropdownMenuItem
					onClick={() => deleteHighlight(highlight, access)}
					variant="destructive"
				>
					<Trash2 /> {highlightDeleteLabel(highlight, access)}
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
