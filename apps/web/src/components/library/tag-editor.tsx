import type { Id } from "@convex/_generated/dataModel";
import type { RefObject } from "react";

import { Popover } from "@base-ui/react/popover";
import { api } from "@convex/_generated/api";
import { useMutation, useQuery } from "convex/react";
import { X } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";

import { errorMessage } from "@/lib/errors";

import type { SavedPage } from "./types";

interface TagEditorProps {
	bookmarkId: Id<"bookmarks">;
	tags: SavedPage["tags"];
	open: boolean;
	onOpenChange: (open: boolean) => void;
	anchor: RefObject<HTMLElement | null>;
}

/** Edits one page's tags, saving each change as it's made. */
export function TagEditor({ bookmarkId, tags, ...popover }: TagEditorProps) {
	const update = useMutation(api.bookmarks.update);
	return (
		<TagPopover
			{...popover}
			names={tags.filter((tag) => !tag.isSystem).map(({ name }) => name)}
			onSave={async (names) => {
				await update({ id: bookmarkId, tags: names });
			}}
			title="Tags"
		/>
	);
}

interface TagPopoverProps extends Pick<
	TagEditorProps,
	"open" | "onOpenChange" | "anchor"
> {
	title: string;
	/** Tags already there, which can be removed. */
	names: string[];
	onSave: (names: string[]) => Promise<void>;
}

export function TagPopover({
	open,
	onOpenChange,
	anchor,
	title,
	names,
	onSave,
}: TagPopoverProps) {
	return (
		<Popover.Root onOpenChange={onOpenChange} open={open}>
			<Popover.Portal>
				<Popover.Positioner
					align="end"
					anchor={anchor}
					className="z-50"
					sideOffset={6}
				>
					{/* Safari doesn't focus a button that is clicked, so name it. */}
					<Popover.Popup
						className="g-menu w-72 max-w-[calc(100vw-2rem)] p-3 outline-none"
						finalFocus={anchor}
					>
						<Popover.Title className="g-label mb-2">{title}</Popover.Title>
						<TagForm names={names} onSave={onSave} />
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

function TagForm({ names, onSave }: Pick<TagPopoverProps, "names" | "onSave">) {
	const [draft, setDraft] = useState("");
	const [saving, setSaving] = useState(false);
	const suggestionsId = useId();
	const allTags = useQuery(api.bookmarks.listTags, {});

	async function save(next: string[]) {
		setSaving(true);
		try {
			await onSave(next);
			setDraft("");
		} catch (error) {
			toast.error(
				errorMessage(error, "Couldn't save those tags. Please try again.")
			);
		} finally {
			setSaving(false);
		}
	}

	function add() {
		const added = draft
			.split(",")
			.map((name) => name.trim().toLowerCase())
			.filter((name) => name && !names.includes(name));
		if (added.length === 0) {
			setDraft("");
			return;
		}
		void save([...names, ...new Set(added)]);
	}

	return (
		<>
			{names.length > 0 && (
				<ul className="mb-2.5 flex flex-wrap gap-1.5">
					{names.map((name) => (
						<li className="g-tag max-w-full pr-1" key={name}>
							<span className="truncate">{name}</span>
							<button
								aria-label={`Remove tag ${name}`}
								className="grid size-6 cursor-pointer place-items-center rounded-md text-soft hover:text-ink"
								disabled={saving}
								onClick={() => void save(names.filter((n) => n !== name))}
								type="button"
							>
								<X aria-hidden="true" className="size-3.5" />
							</button>
						</li>
					))}
				</ul>
			)}
			<form
				className="flex gap-2"
				onSubmit={(event) => {
					event.preventDefault();
					add();
				}}
			>
				<input
					aria-label="Add a tag"
					autoComplete="off"
					className="g-field min-w-0"
					list={suggestionsId}
					onChange={(event) => setDraft(event.target.value)}
					placeholder="Add a tag"
					readOnly={saving}
					value={draft}
				/>
				<button
					className="g-button"
					disabled={saving || !draft.trim()}
					type="submit"
				>
					Add
				</button>
				<datalist id={suggestionsId}>
					{allTags
						?.filter((tag) => !tag.isSystem && !names.includes(tag.name))
						.map((tag) => (
							<option key={tag._id} value={tag.name}>
								{tag.name}
							</option>
						))}
				</datalist>
			</form>
		</>
	);
}
