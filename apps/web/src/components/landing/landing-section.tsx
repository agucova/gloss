import type { ReactNode } from "react";

/** A title in the left column, and what it's about beside it. */
export function LandingSection({
	id,
	title,
	children,
}: {
	id: string;
	title: string;
	children: ReactNode;
}) {
	return (
		<section
			aria-labelledby={id}
			className="grid gap-x-10 gap-y-6 border-t border-rule py-13 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] md:py-16"
		>
			<h2
				className="max-w-[16ch] font-display text-[1.75rem] leading-[1.2] font-medium text-balance"
				id={id}
			>
				{title}
			</h2>
			<div className="min-w-0">{children}</div>
		</section>
	);
}
