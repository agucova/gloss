const DAY = 24 * 60 * 60 * 1000;

function startOfDay(time: number): number {
	return new Date(time).setHours(0, 0, 0, 0);
}

/** "today", "yesterday", "Friday", "12 Mar", "12 Mar 2024". */
export function relativeDay(time: number, now = Date.now()): string {
	// Rounded, since a day is an hour longer or shorter twice a year.
	const days = Math.round((startOfDay(now) - startOfDay(time)) / DAY);
	if (days <= 0) return "today";
	if (days === 1) return "yesterday";
	const date = new Date(time);
	if (days < 7) return date.toLocaleDateString(undefined, { weekday: "long" });
	const thisYear = date.getFullYear() === new Date(now).getFullYear();
	return date.toLocaleDateString(undefined, {
		day: "numeric",
		month: "short",
		year: thisYear ? undefined : "numeric",
	});
}
