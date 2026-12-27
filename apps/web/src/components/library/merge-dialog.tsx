import type { Id } from "@convex/_generated/dataModel";

import { api } from "@convex/_generated/api";
import { useMutation } from "convex/react";
import { useId, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/ui/dialog";
import { pageCount } from "@/lib/audience-change";
import { errorMessage } from "@/lib/errors";

export interface ListedTag {
	_id: Id<"tags">;
	name: string;
	pages: number;
}

interface MergeDialogProps {
	/** One tag to merge into any other, or several to merge into one of them. */
	from: ListedTag[];
	/** Already decided, when a rename met an existing tag. */
	into?: ListedTag;
	all: ListedTag[];
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onMerged: (message: string, undoId: Id<"tagUndos">) => void;
}

function listNames(tags: ListedTag[]) {
	return new Intl.ListFormat("en").format(tags.map(({ name }) => `“${name}”`));
}

export function MergeDialog({
	from,
	into: decided,
	all,
	open,
	onOpenChange,
	onMerged,
}: MergeDialogProps) {
	const merge = useMutation(api.tags.merge);
	const selectId = useId();
	const isSeveral = from.length > 1;
	const choices = isSeveral
		? from
		: all.filter(({ _id }) => _id !== from[0]?._id);
	// Among several, the most used name is the likeliest to be kept.
	const [intoId, setIntoId] = useState(
		isSeveral ? from.toSorted((a, b) => b.pages - a.pages)[0]?._id : undefined
	);
	const into = decided ?? choices.find(({ _id }) => _id === intoId);
	const replaced = from.filter(({ _id }) => _id !== into?._id);

	let title = `Merge ${listNames(from)} into another tag?`;
	if (decided) title = `“${decided.name}” already exists. Merge them?`;
	else if (isSeveral) title = `Merge ${from.length} tags?`;

	async function confirm() {
		if (!into) return false;
		try {
			const { undoId, pages } = await merge({
				from: replaced.map(({ _id }) => _id),
				into: into._id,
			});
			onMerged(
				`Merged into “${into.name}”. Changed ${pageCount(pages)}.`,
				undoId
			);
		} catch (error) {
			toast.error(errorMessage(error, "Couldn't merge these tags."));
			return false;
		}
	}

	return (
		<ConfirmDialog
			canConfirm={into !== undefined}
			confirmLabel="Merge"
			description={`Pages tagged ${listNames(replaced)} will have ${into ? `“${into.name}”` : "the other tag"} instead.`}
			onConfirm={confirm}
			onOpenChange={onOpenChange}
			open={open}
			title={title}
			tone="main"
		>
			{!decided && (
				<>
					<label className="mb-1.5 block text-body" htmlFor={selectId}>
						{isSeveral ? "Name to keep" : "Merge into"}
					</label>
					<select
						className="g-field"
						id={selectId}
						onChange={({ target }) =>
							setIntoId(choices.find(({ _id }) => _id === target.value)?._id)
						}
						value={intoId ?? ""}
					>
						{!isSeveral && (
							<option disabled value="">
								Choose a tag
							</option>
						)}
						{choices.map(({ _id, name, pages }) => (
							<option key={_id} value={_id}>
								{name} ({pageCount(pages)})
							</option>
						))}
					</select>
				</>
			)}
		</ConfirmDialog>
	);
}
