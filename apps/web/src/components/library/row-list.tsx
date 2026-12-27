import { type ReactNode, useState } from "react";

import type { LibraryRow, SavedPage } from "./types";

import { hideDeleted } from "./hide-deleted";
import { BookmarkActions, UnsavedActions } from "./item-actions";
import { PageRow } from "./page-row";
import { usePendingDeletes } from "./pending-deletes";
import { returnFocusToRow, useRowShortcuts } from "./row-shortcuts";
import { SelectionBar } from "./selection-bar";

interface RowListProps {
	list: "/library" | "/read-later";
	rows: LibraryRow[];
	/** Instead of the rows, once all of them are on their way out. */
	empty: ReactNode;
}

/** Pages one per row, with keys to move between them and a bar for several. */
export function RowList({ list, rows, empty }: RowListProps) {
	const hidden = usePendingDeletes();
	const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
	// Whole pages rather than ids: a selected row may scroll out of what is
	// loaded, and the questions name exact counts.
	const [selected, setSelected] = useState<ReadonlyMap<string, SavedPage>>(
		new Map()
	);
	useRowShortcuts();

	const shown = rows.flatMap((row) => hideDeleted(row, hidden) ?? []);
	// The newest version of each, so that a change made meanwhile is counted.
	const current = new Map(
		rows.flatMap(({ bookmark }) => (bookmark ? [[bookmark._id, bookmark]] : []))
	);
	const pages = [...selected.values()]
		.filter(({ _id }) => !hidden.has(_id))
		.map((page) => current.get(page._id) ?? page);

	function toggle(page: SavedPage) {
		const next = new Map(selected);
		if (!next.delete(page._id)) next.set(page._id, page);
		setSelected(next);
	}

	function setRowOpen(urlHash: string, isOpen: boolean) {
		const next = new Set(open);
		if (isOpen) next.add(urlHash);
		else next.delete(urlHash);
		setOpen(next);
	}

	if (shown.length === 0) return empty;

	return (
		<>
			<ul className="-mt-4">
				{shown.map((row) => {
					const { bookmark, urlHash } = row;
					const showsHighlights = {
						isOpen: open.has(urlHash),
						onOpenChange: (isOpen: boolean) => setRowOpen(urlHash, isOpen),
					};
					return (
						<li key={urlHash}>
							<PageRow
								{...showsHighlights}
								actions={
									bookmark ? (
										<BookmarkActions
											{...showsHighlights}
											bookmark={bookmark}
											highlights={row.highlights}
											isSelected={selected.has(bookmark._id)}
											list={list}
											onSelect={() => toggle(bookmark)}
										/>
									) : (
										<UnsavedActions {...showsHighlights} row={row} />
									)
								}
								list={list}
								row={row}
								selection={
									bookmark
										? {
												isSelected: selected.has(bookmark._id),
												isActive: pages.length > 0,
												onToggle: () => toggle(bookmark),
											}
										: undefined
								}
							/>
						</li>
					);
				})}
			</ul>
			{pages.length > 0 && (
				<>
					<div className="h-20" />
					<SelectionBar
						onChange={(left) => {
							setSelected(new Map(left.map((page) => [page._id, page])));
							if (left.length === 0) returnFocusToRow(pages.at(-1)?.urlHash);
						}}
						pages={pages}
					/>
				</>
			)}
		</>
	);
}
