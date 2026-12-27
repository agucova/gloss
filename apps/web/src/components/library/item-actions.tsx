import type { Id } from "@convex/_generated/dataModel";

import { api } from "@convex/_generated/api";
import { cn } from "@gloss/dashboard";
import { useMutation } from "convex/react";
import { Check, Clock, MoreHorizontal, Star, Tag, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import type { BookmarkTag } from "@/components/cards";
import type { CuriusFields } from "@/components/cards/utils";

import { isStillOnCurius } from "@/components/cards/utils";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { errorMessage } from "@/lib/errors";

import type { Audience } from "./audience";

import { AudienceItems } from "./audience";
import {
	canRemoveCopy,
	deletedMessage,
	deleteLabel,
	useSavesToCurius,
} from "./on-curius";
import { deleteWithUndo } from "./pending-deletes";
import { TagEditor } from "./tag-editor";

/** Hidden until hover where hovering exists; always visible on touch. */
const QUIET =
	"text-muted-foreground transition-opacity [@media(hover:hover)]:not-group-hover:not-group-focus-within:not-aria-expanded:opacity-0";

interface BookmarkActionsProps {
	bookmark: CuriusFields & {
		_id: Id<"bookmarks">;
		tags?: BookmarkTag[];
		visibility?: Audience["visibility"];
	};
}

export function BookmarkActions({ bookmark }: BookmarkActionsProps) {
	const [editingTags, setEditingTags] = useState(false);
	const menuRef = useRef<HTMLButtonElement>(null);
	const toggleReadLater = useMutation(api.bookmarks.toggleReadLater);
	const toggleFavorite = useMutation(api.bookmarks.toggleFavorite);
	const update = useMutation(api.bookmarks.update);
	const savesToCurius = useSavesToCurius();

	const tags = bookmark.tags ?? [];
	const isToRead = tags.some((tag) => tag.name === "to-read");
	const isFavorite = tags.some((tag) => tag.name === "favorites");
	const readLaterLabel = isToRead
		? "Remove from Read later"
		: "Add to Read later";

	async function setAudience({ visibility, toCurius }: Audience) {
		await run(() => update({ id: bookmark._id, visibility, toCurius }));
		if (!toCurius && bookmark.toCurius && bookmark.curius?.state === "sent") {
			toast("This is still on Curius.", {
				duration: 10_000,
				action: {
					label: "Open Curius",
					onClick: () =>
						window.open("https://curius.app", "_blank", "noopener"),
				},
			});
		}
	}

	async function run(action: () => Promise<unknown>, done?: string) {
		try {
			await action();
			if (done) toast(done);
		} catch {
			toast.error("That didn't save. Please try again.");
		}
	}

	return (
		<div className="flex shrink-0 items-center">
			<Button
				aria-label={readLaterLabel}
				className={cn(!isToRead && QUIET)}
				onClick={() =>
					run(
						() => toggleReadLater({ id: bookmark._id }),
						isToRead ? "Removed from Read later" : "Added to Read later"
					)
				}
				size="icon-sm"
				title={readLaterLabel}
				variant="ghost"
			>
				{isToRead ? <Check /> : <Clock />}
			</Button>
			<DropdownMenu>
				<DropdownMenuTrigger
					render={
						<Button
							aria-label="More actions"
							className={QUIET}
							ref={menuRef}
							size="icon-sm"
							variant="ghost"
						/>
					}
				>
					<MoreHorizontal />
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end">
					<DropdownMenuItem
						onClick={() => run(() => toggleFavorite({ id: bookmark._id }))}
					>
						<Star className={cn(isFavorite && "fill-current")} />
						{isFavorite ? "Remove favorite" : "Favorite"}
					</DropdownMenuItem>
					<DropdownMenuItem onClick={() => setEditingTags(true)}>
						<Tag /> Edit tags
					</DropdownMenuItem>
					<DropdownMenuSeparator />
					<AudienceItems
						// Pages to read later never go to Curius.
						offersCurius={
							savesToCurius && bookmark.importSource !== "curius" && !isToRead
						}
						onSelect={(audience) => void setAudience(audience)}
						isStillOnCurius={isStillOnCurius(bookmark)}
						toCurius={bookmark.toCurius === true}
						visibility={bookmark.visibility}
					/>
					<DropdownMenuSeparator />
					<DropdownMenuItem
						onClick={() =>
							deleteWithUndo(
								{ kind: "bookmark", id: bookmark._id },
								deletedMessage("bookmark", bookmark, savesToCurius)
							)
						}
						variant="destructive"
					>
						<Trash2 /> {deleteLabel(bookmark, savesToCurius)}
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
		</div>
	);
}

interface HighlightActionsProps {
	highlight: CuriusFields & {
		_id: Id<"highlights">;
		visibility: Audience["visibility"];
	};
}

export function HighlightActions({ highlight }: HighlightActionsProps) {
	const update = useMutation(api.highlights.update);

	const removeCopy = useMutation(api.curius.removeCopy);
	const savesToCurius = useSavesToCurius();
	async function setAudience({ visibility, toCurius }: Audience) {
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
		if (!toCurius && canRemoveCopy(highlight, savesToCurius)) {
			toast("This is still on Curius.", {
				duration: 10_000,
				action: { label: "Remove it there", onClick: () => void remove() },
			});
		}
	}

	async function remove() {
		try {
			await removeCopy({ highlightId: highlight._id });
			toast("It's being removed from Curius.");
		} catch (error) {
			toast.error(errorMessage(error, "Couldn't remove it from Curius."));
		}
	}

	return (
		<DropdownMenu>
			<DropdownMenuTrigger
				render={
					<Button
						aria-label="Highlight actions"
						className={QUIET}
						size="icon-sm"
						variant="ghost"
					/>
				}
			>
				<MoreHorizontal />
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end">
				<AudienceItems
					offersCurius={savesToCurius && highlight.importSource !== "curius"}
					onSelect={(audience) => void setAudience(audience)}
					isStillOnCurius={isStillOnCurius(highlight)}
					toCurius={highlight.toCurius === true}
					visibility={highlight.visibility}
				/>
				<DropdownMenuSeparator />
				<DropdownMenuItem
					onClick={() =>
						deleteWithUndo(
							{ kind: "highlight", id: highlight._id },
							deletedMessage("highlight", highlight, savesToCurius)
						)
					}
					variant="destructive"
				>
					<Trash2 /> {deleteLabel(highlight, savesToCurius)}
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
