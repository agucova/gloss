import type { Id } from "@convex/_generated/dataModel";
import type { RefObject } from "react";

import { Popover } from "@base-ui/react/popover";
import { api } from "@convex/_generated/api";
import { useMutation, useQuery } from "convex/react";
import { X } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";

import type { BookmarkTag } from "@/components/cards";

import { Input } from "@/components/ui/input";

interface TagEditorProps {
	bookmarkId: Id<"bookmarks">;
	tags: BookmarkTag[];
	open: boolean;
	onOpenChange: (open: boolean) => void;
	anchor: RefObject<HTMLElement | null>;
}

export function TagEditor({
	bookmarkId,
	tags,
	open,
	onOpenChange,
	anchor,
}: TagEditorProps) {
	return (
		<Popover.Root onOpenChange={onOpenChange} open={open}>
			<Popover.Portal>
				<Popover.Positioner
					align="end"
					anchor={anchor}
					className="z-50"
					sideOffset={6}
				>
					<Popover.Popup className="w-72 rounded-lg bg-popover p-3 text-popover-foreground shadow-md ring-1 ring-border outline-none">
						<Popover.Title className="mb-2 text-sm font-medium">
							Tags
						</Popover.Title>
						<TagForm bookmarkId={bookmarkId} tags={tags} />
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

function TagForm({
	bookmarkId,
	tags,
}: Pick<TagEditorProps, "bookmarkId" | "tags">) {
	const [draft, setDraft] = useState("");
	const [saving, setSaving] = useState(false);
	const suggestionsId = useId();
	const allTags = useQuery(api.bookmarks.listTags, {});
	const update = useMutation(api.bookmarks.update);

	const custom = tags.filter((tag) => !tag.isSystem);
	const names = new Set(custom.map((tag) => tag.name));

	async function save(next: string[]) {
		setSaving(true);
		try {
			await update({ id: bookmarkId, tags: next });
			setDraft("");
		} catch {
			toast.error("Couldn't save those tags. Please try again.");
		} finally {
			setSaving(false);
		}
	}

	function add() {
		const added = draft
			.split(",")
			.map((name) => name.trim().toLowerCase())
			.filter((name) => name && !names.has(name));
		if (added.length === 0) {
			setDraft("");
			return;
		}
		void save([...names, ...added]);
	}

	return (
		<>
			{custom.length > 0 && (
				<ul className="mb-2 flex flex-wrap gap-1.5">
					{custom.map((tag) => (
						<li
							className="flex max-w-full items-center gap-1 rounded-full bg-muted py-0.5 pr-1 pl-2.5 text-xs"
							key={tag._id}
						>
							<span className="truncate">{tag.name}</span>
							<button
								aria-label={`Remove tag ${tag.name}`}
								className="rounded-full p-1 text-muted-foreground hover:text-foreground"
								disabled={saving}
								onClick={() =>
									void save([...names].filter((name) => name !== tag.name))
								}
								type="button"
							>
								<X className="h-3 w-3" />
							</button>
						</li>
					))}
				</ul>
			)}
			<form
				onSubmit={(event) => {
					event.preventDefault();
					add();
				}}
			>
				<Input
					aria-label="Add a tag"
					className="h-9 text-sm"
					disabled={saving}
					list={suggestionsId}
					onChange={(event) => setDraft(event.target.value)}
					placeholder="Add a tag and press Enter"
					value={draft}
				/>
				<datalist id={suggestionsId}>
					{allTags
						?.filter((tag) => !tag.isSystem && !names.has(tag.name))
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
