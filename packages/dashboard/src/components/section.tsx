/** @jsxImportSource react */
import type { ReactNode } from "react";

interface SectionProps {
	title: string;
	children: ReactNode;
}

/** A part of the side column. */
export function Section({ title, children }: SectionProps) {
	return (
		<section className="min-w-0 wrap-anywhere">
			<h2 className="g-label mb-2">{title}</h2>
			{children}
		</section>
	);
}
