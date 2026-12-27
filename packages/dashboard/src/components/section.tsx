/** @jsxImportSource react */
import type { ReactNode } from "react";

interface SectionProps {
	title: string;
	action?: { label: string; href: string };
	children: ReactNode;
}

export function Section({ title, action, children }: SectionProps) {
	return (
		<section className="min-w-0 wrap-anywhere">
			<div className="mb-5 flex items-baseline justify-between gap-4">
				<h2 className="text-meta font-medium text-muted-foreground">{title}</h2>
				{action && (
					<a
						className="text-meta text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
						href={action.href}
					>
						{action.label}
					</a>
				)}
			</div>
			{children}
		</section>
	);
}
