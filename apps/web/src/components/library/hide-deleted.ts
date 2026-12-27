interface Row {
	bookmark: { _id: string } | null;
	highlights: { items: { _id: string }[]; total: number };
}

/**
 * A row without what is being deleted. Highlights outlive their page, so a row
 * goes only when nothing of it is left.
 */
export function hideDeleted<T extends Row>(
	row: T,
	hidden: ReadonlySet<string>
): T | null {
	const { items, total } = row.highlights;
	const isPageHidden = row.bookmark !== null && hidden.has(row.bookmark._id);
	const kept = items.filter(({ _id }) => !hidden.has(_id));
	if (!isPageHidden && kept.length === items.length) return row;
	const bookmark = isPageHidden ? null : row.bookmark;
	const left = total - (items.length - kept.length);
	if (!bookmark && left <= 0) return null;
	return { ...row, bookmark, highlights: { items: kept, total: left } };
}
