import { api } from "@convex/_generated/api";
import { cn } from "@gloss/dashboard";
import { audiencesFor, type Visibility } from "@gloss/dashboard/utils/audience";
import { useMutation } from "convex/react";
import { Eye, Tag, Trash2, X } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/ui/dialog";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
	type AudienceChange,
	describeChange,
	pageCount,
	planChange,
} from "@/lib/audience-change";

import type { SavedPage } from "./types";

import { intendedVisibility } from "./audience";
import { countPages, runForAll } from "./bulk";
import { TagPopover } from "./tag-editor";

const ACTION =
	"g-menu-item min-h-9 w-auto px-2.5 whitespace-nowrap pointer-coarse:min-h-11 [&_svg]:size-4";

interface SelectionBarProps {
	pages: SavedPage[];
	/** Called with what is still worth having selected. */
	onChange: (pages: SavedPage[]) => void;
}

/** What to do with the selected pages. Asks first, naming exact counts. */
export function SelectionBar({ pages, onChange }: SelectionBarProps) {
	const update = useMutation(api.bookmarks.update);
	const remove = useMutation(api.bookmarks.remove);
	const [change, setChange] = useState<AudienceChange>();
	const [asking, setAsking] = useState<"audience" | "delete">();
	const [isTagging, setIsTagging] = useState(false);
	const tagRef = useRef<HTMLButtonElement>(null);
	const counts = countPages(pages);

	/** Keeps what failed selected, so that trying again is one press. */
	async function apply(
		targets: SavedPage[],
		action: (page: SavedPage) => Promise<unknown>,
		{ done, failed }: { done: string; failed: string }
	) {
		const left = await runForAll(targets, action);
		if (left.length > 0) {
			toast.error(`${failed} ${pageCount(left.length)}. Try again.`);
		} else {
			toast(done);
		}
		onChange(left);
	}

	async function changeAudience(to: Visibility) {
		await apply(
			pages.filter((page) => intendedVisibility(page) !== to),
			({ _id }) =>
				update({
					id: _id,
					visibility: to,
					// Curius is public, so nothing private can be meant for it.
					...(to === "private" && { toCurius: false }),
				}),
			{ done: "Changed", failed: "Couldn't change" }
		);
	}

	async function addTags(names: string[]) {
		setIsTagging(false);
		const ownTags = (page: SavedPage) =>
			page.tags.filter((tag) => !tag.isSystem).map(({ name }) => name);
		const targets = pages.filter((page) => {
			const own = ownTags(page);
			return names.some((name) => !own.includes(name));
		});
		const failed = await runForAll(targets, (page) =>
			update({ id: page._id, tags: [...new Set([...ownTags(page), ...names])] })
		);
		if (failed.length > 0) {
			toast.error(`Couldn't tag ${pageCount(failed.length)}. Try again.`);
			onChange(failed);
			return;
		}
		onChange([]);
		toast(`Tagged ${pageCount(targets.length)}`, {
			action: {
				label: "Undo",
				onClick: async () => {
					const stuck = await runForAll(targets, (page) =>
						update({ id: page._id, tags: ownTags(page) })
					);
					if (stuck.length > 0) {
						toast.error(`Couldn't undo ${pageCount(stuck.length)}.`);
					}
				},
			},
		});
	}

	const onCurius = pages.filter(({ curius }) => curius?.state === "sent");

	return (
		<>
			{/* Messages would otherwise open on top of the bar. */}
			<style>{`[data-sonner-toaster] { --offset-bottom: 84px !important; --mobile-offset-bottom: 84px !important; }`}</style>
			<div
				aria-label="Selected pages"
				className="g-message fixed bottom-5 left-1/2 z-40 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-0.5 px-1.5 py-1"
				role="toolbar"
			>
				<p aria-live="polite" className="pr-2 pl-2.5 whitespace-nowrap">
					{pages.length.toLocaleString()} selected
				</p>
				<DropdownMenu>
					<DropdownMenuTrigger className={ACTION}>
						<Eye aria-hidden="true" />
						<Label>Who can see {pages.length === 1 ? "it" : "them"}</Label>
					</DropdownMenuTrigger>
					<DropdownMenuContent align="center" side="top">
						{audiencesFor(false).map(({ visibility, label }) => {
							const plan = planChange(counts, visibility);
							return (
								<DropdownMenuItem
									disabled={plan.total === 0}
									key={visibility}
									onClick={() => {
										setChange(plan);
										setAsking("audience");
									}}
								>
									{label}
								</DropdownMenuItem>
							);
						})}
					</DropdownMenuContent>
				</DropdownMenu>
				<button
					className={ACTION}
					onClick={() => setIsTagging(true)}
					ref={tagRef}
					type="button"
				>
					<Tag aria-hidden="true" />
					<Label>Tag</Label>
				</button>
				<button
					className={cn(ACTION, "g-menu-item-bad")}
					onClick={() => setAsking("delete")}
					type="button"
				>
					<Trash2 aria-hidden="true" />
					<Label>Delete</Label>
				</button>
				<button
					aria-label="Clear selection"
					className="g-icon-button"
					onClick={() => onChange([])}
					title="Clear selection"
					type="button"
				>
					<X aria-hidden="true" className="size-4" />
				</button>
			</div>

			<TagPopover
				anchor={tagRef}
				names={[]}
				onOpenChange={setIsTagging}
				onSave={addTags}
				open={isTagging}
				title={`Tag ${pageCount(pages.length)}`}
			/>
			{change && (
				<ConfirmDialog
					{...describeChange(change)}
					onConfirm={() => changeAudience(change.to)}
					onOpenChange={(open) => !open && setAsking(undefined)}
					open={asking === "audience"}
					tone="main"
				/>
			)}
			<ConfirmDialog
				confirmLabel={`Delete ${pageCount(pages.length)}`}
				description={`This can't be undone. Your highlights on ${pages.length === 1 ? "it" : "them"} stay.${
					onCurius.length > 0
						? ` ${onCurius.length === pages.length ? "Copies" : `The ${pageCount(onCurius.length)} already`} on Curius stay there. You can delete them on Curius.`
						: ""
				}`}
				onConfirm={() =>
					apply(pages, ({ _id }) => remove({ id: _id }), {
						done: `Deleted ${pageCount(pages.length)}`,
						failed: "Couldn't delete",
					})
				}
				onOpenChange={(open) => !open && setAsking(undefined)}
				open={asking === "delete"}
				title={`Delete ${pageCount(pages.length)} from Gloss?`}
			/>
		</>
	);
}

/** Only an icon where there's no room, though still read out. */
function Label({ children }: { children: ReactNode }) {
	return <span className="max-[760px]:sr-only">{children}</span>;
}
