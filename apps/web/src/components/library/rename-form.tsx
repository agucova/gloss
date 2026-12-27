import type { Id } from "@convex/_generated/dataModel";

import { api } from "@convex/_generated/api";
import { useMutation } from "convex/react";
import { useEffect, useRef, useState } from "react";

import { errorMessage } from "@/lib/errors";

import type { ListedTag } from "./merge-dialog";

interface RenameFormProps {
	tag: ListedTag;
	/** Another tag has this name already. */
	onConflict: (id: Id<"tags">) => void;
	onDone: () => void;
}

/** Takes the place of a tag in its list. */
export function RenameForm({ tag, onConflict, onDone }: RenameFormProps) {
	const rename = useMutation(api.tags.rename);
	const [name, setName] = useState(tag.name);
	const [error, setError] = useState<string>();
	const [isBusy, setIsBusy] = useState(false);
	const inputRef = useRef<HTMLInputElement>(null);

	useEffect(() => {
		// After the menu that opened this has handed focus back to its button.
		const frame = requestAnimationFrame(() => inputRef.current?.select());
		return () => cancelAnimationFrame(frame);
	}, []);

	async function save() {
		setIsBusy(true);
		try {
			const { conflict } = await rename({ id: tag._id, name });
			if (conflict) onConflict(conflict);
			else onDone();
		} catch (cause) {
			setError(errorMessage(cause, "Couldn't rename this tag."));
			setIsBusy(false);
		}
	}

	return (
		<form
			className="w-full py-2"
			onSubmit={(event) => {
				event.preventDefault();
				if (name.trim() && !isBusy) void save();
			}}
		>
			<div className="flex gap-2">
				<input
					aria-describedby={error && "rename-error"}
					aria-invalid={error !== undefined}
					aria-label={`New name for ${tag.name}`}
					autoCapitalize="none"
					autoComplete="off"
					className="g-field min-w-0"
					onChange={({ target }) => {
						setName(target.value);
						setError(undefined);
					}}
					onKeyDown={({ key }) => key === "Escape" && onDone()}
					ref={inputRef}
					value={name}
				/>
				<button
					className="g-button"
					disabled={isBusy || !name.trim()}
					type="submit"
				>
					Rename
				</button>
				<button className="g-text-button px-2" onClick={onDone} type="button">
					Cancel
				</button>
			</div>
			{error && (
				<p className="mt-1.5 text-meta text-bad" id="rename-error" role="alert">
					{error}
				</p>
			)}
		</form>
	);
}
