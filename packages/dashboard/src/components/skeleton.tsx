/** @jsxImportSource react */
import { useEffect, useState } from "react";

import { cn } from "../utils/cn";

const DELAY_MS = 200;

interface SkeletonProps {
	/** What is loading, for screen readers. */
	label: string;
	/** Each line's width and any extra space, as Tailwind classes. */
	lines: readonly string[];
}

/** Grey lines, once waiting is long enough to notice. */
export function Skeleton({ label, lines }: SkeletonProps) {
	const [isLate, setIsLate] = useState(false);
	useEffect(() => {
		const timer = setTimeout(() => setIsLate(true), DELAY_MS);
		return () => clearTimeout(timer);
	}, []);
	if (!isLate) return null;
	return (
		<output aria-label={label} className="block space-y-3">
			{lines.map((line) => (
				<span
					aria-hidden="true"
					className={cn("block h-4 rounded-sm bg-wash", line)}
					key={line}
				/>
			))}
		</output>
	);
}
