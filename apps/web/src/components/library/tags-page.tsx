import type { Id } from "@convex/_generated/dataModel";

import { api } from "@convex/_generated/api";
import { CatchBoundary, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { Merge, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { pageCount } from "@/lib/audience-change";
import { errorMessage } from "@/lib/errors";

import { LibraryFrame } from "./library-frame";
import { EmptyState, ListFailed, LoadingRows } from "./list-parts";
import { type ListedTag, MergeDialog } from "./merge-dialog";
import { RenameForm } from "./rename-form";

type Order = "uses" | "name";

/** With this many, scanning for one takes longer than typing it. */
const FILTER_FROM = 12;

export function TagsPage() {
	const [order, setOrder] = useState<Order>("uses");
	return (
		<LibraryFrame
			controls={
				<label>
					<span className="sr-only">Order</span>
					<select
						className="g-field w-auto"
						onChange={({ target }) =>
							setOrder(target.value === "name" ? "name" : "uses")
						}
						value={order}
					>
						<option value="uses">Most used</option>
						<option value="name">A to Z</option>
					</select>
				</label>
			}
		>
			<CatchBoundary errorComponent={ListFailed} getResetKey={() => "tags"}>
				<TagList order={order} />
			</CatchBoundary>
		</LibraryFrame>
	);
}

interface Merging {
	from: ListedTag[];
	into?: ListedTag;
}

function TagList({ order }: { order: Order }) {
	const all = useQuery(api.bookmarks.listTags, {});
	const remove = useMutation(api.tags.remove);
	const undo = useMutation(api.tags.undo);
	const [filter, setFilter] = useState("");
	const [selected, setSelected] = useState<ReadonlySet<Id<"tags">>>(new Set());
	const [renaming, setRenaming] = useState<Id<"tags">>();
	const [merging, setMerging] = useState<Merging>();
	const [isAsking, setIsAsking] = useState(false);

	if (!all) return <LoadingRows />;
	const tags: ListedTag[] = all
		.filter(({ isSystem }) => !isSystem)
		.map(({ _id, name, bookmarkCount }) => ({
			_id,
			name,
			pages: bookmarkCount,
		}));
	if (tags.length === 0) return <NoTags />;

	const shown = tags
		.filter(({ name }) => name.includes(filter.trim().toLowerCase()))
		.toSorted((a, b) =>
			order === "name"
				? a.name.localeCompare(b.name)
				: b.pages - a.pages || a.name.localeCompare(b.name)
		);
	const chosen = tags.filter(({ _id }) => selected.has(_id));

	function toggle(id: Id<"tags">) {
		const next = new Set(selected);
		if (!next.delete(id)) next.add(id);
		setSelected(next);
	}

	function askToMerge(next: Merging) {
		setMerging(next);
		setIsAsking(true);
	}

	function offerUndo(message: string, undoId: Id<"tagUndos">) {
		toast(message, {
			action: {
				label: "Undo",
				onClick: async () => {
					try {
						await undo({ undoId });
					} catch (error) {
						toast.error(errorMessage(error, "Couldn't undo that."));
					}
				},
			},
		});
	}

	async function removeTag({ _id, name }: ListedTag) {
		try {
			const { undoId, pages } = await remove({ id: _id });
			offerUndo(
				pages === 0
					? `Deleted “${name}”`
					: `Deleted “${name}”. ${pageCount(pages)} had it, and ${pages === 1 ? "stays" : "stay"} in your library.`,
				undoId
			);
		} catch (error) {
			toast.error(errorMessage(error, "Couldn't delete this tag."));
		}
	}

	return (
		<div className="max-w-[720px]">
			<div className="mb-2 flex min-h-10 flex-wrap items-center gap-x-4 gap-y-2">
				{tags.length >= FILTER_FROM && (
					<input
						aria-label="Find a tag"
						className="g-field w-60 max-w-full"
						onChange={({ target }) => setFilter(target.value)}
						onKeyDown={({ key }) => key === "Escape" && setFilter("")}
						placeholder="Find a tag"
						type="search"
						value={filter}
					/>
				)}
				{chosen.length >= 2 ? (
					<button
						className="g-button"
						onClick={() => askToMerge({ from: chosen })}
						type="button"
					>
						Merge {chosen.length} tags
					</button>
				) : (
					tags.length > 1 && (
						<p className="g-details">
							{chosen.length === 0
								? "Select tags to merge them."
								: "Select one more to merge them."}
						</p>
					)
				)}
				{chosen.length > 0 && (
					<button
						className="g-text-button min-h-6 text-meta"
						onClick={() => setSelected(new Set())}
						type="button"
					>
						Clear
					</button>
				)}
			</div>

			{shown.length === 0 && (
				<p className="py-8.5 text-body">No tag matches “{filter.trim()}”.</p>
			)}
			<ul>
				{shown.map((tag) => (
					<li
						className="flex min-h-13 items-center gap-3 border-b border-rule"
						key={tag._id}
					>
						{renaming === tag._id ? (
							<RenameForm
								onConflict={(id) => {
									setRenaming(undefined);
									askToMerge({
										from: [tag],
										into: tags.find(({ _id }) => _id === id),
									});
								}}
								onDone={() => setRenaming(undefined)}
								tag={tag}
							/>
						) : (
							<>
								{tags.length > 1 && (
									<label className="grid size-6 shrink-0 cursor-pointer place-items-center pointer-coarse:h-11">
										<input
											aria-label={`Select ${tag.name}`}
											checked={selected.has(tag._id)}
											className="size-4 cursor-pointer accent-ink"
											onChange={() => toggle(tag._id)}
											type="checkbox"
										/>
									</label>
								)}
								<Link
									className="min-w-0 truncate text-body underline-offset-4 hover:underline"
									search={{ tag: tag.name }}
									to="/library"
								>
									{tag.name}
								</Link>
								<span className="g-details ml-auto shrink-0 tabular-nums">
									{pageCount(tag.pages)}
								</span>
								<TagMenu
									canMerge={tags.length > 1}
									onDelete={() => void removeTag(tag)}
									onMerge={() => askToMerge({ from: [tag] })}
									onRename={() => setRenaming(tag._id)}
									tag={tag}
								/>
							</>
						)}
					</li>
				))}
			</ul>

			{merging && (
				<MergeDialog
					{...merging}
					all={tags}
					// Starts over with the right name chosen.
					key={[...merging.from, merging.into].map((t) => t?._id).join()}
					onMerged={(message, undoId) => {
						setSelected(new Set());
						offerUndo(message, undoId);
					}}
					onOpenChange={setIsAsking}
					open={isAsking}
				/>
			)}
		</div>
	);
}

function TagMenu({
	tag,
	canMerge,
	onRename,
	onMerge,
	onDelete,
}: {
	tag: ListedTag;
	canMerge: boolean;
	onRename: () => void;
	onMerge: () => void;
	onDelete: () => void;
}) {
	return (
		<DropdownMenu>
			<DropdownMenuTrigger
				aria-label={`More for ${tag.name}`}
				className="g-icon-button"
				title="More"
			>
				<MoreHorizontal aria-hidden="true" className="size-4.5" />
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end">
				<DropdownMenuItem onClick={onRename}>
					<Pencil /> Rename
				</DropdownMenuItem>
				{canMerge && (
					<DropdownMenuItem onClick={onMerge}>
						<Merge /> Merge into another tag
					</DropdownMenuItem>
				)}
				<DropdownMenuSeparator />
				<DropdownMenuItem onClick={onDelete} variant="destructive">
					<Trash2 /> Delete
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

function NoTags() {
	return (
		<EmptyState
			action={
				<Link className="g-button" to="/library">
					Go to your library
				</Link>
			}
		>
			You have no tags yet. Add one while saving a page, or from its menu in
			your library.
		</EmptyState>
	);
}
