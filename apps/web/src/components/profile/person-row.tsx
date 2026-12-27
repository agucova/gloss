import type { ReactNode } from "react";

import { Link } from "@tanstack/react-router";

import { Avatar } from "@/components/ui/avatar";

interface PersonRowProps {
	person: { name: string; username?: string | null; image?: string | null };
	/** Replaces the username line. */
	detail?: string;
	children?: ReactNode;
}

export function PersonRow({ person, detail, children }: PersonRowProps) {
	const subtitle = detail ?? (person.username && `@${person.username}`);
	const identity = (
		<>
			<Avatar image={person.image} name={person.name} />
			<span className="min-w-0">
				<span className="block truncate text-sm font-medium text-foreground">
					{person.name}
				</span>
				{subtitle && (
					<span className="block truncate text-xs text-muted-foreground">
						{subtitle}
					</span>
				)}
			</span>
		</>
	);

	return (
		<li className="flex min-h-14 items-center justify-between gap-3 py-2">
			{person.username ? (
				<Link
					className="flex min-w-0 flex-1 items-center gap-3 rounded-md outline-none hover:opacity-80 focus-visible:ring-2 focus-visible:ring-ring"
					params={{ username: person.username }}
					to="/u/$username"
				>
					{identity}
				</Link>
			) : (
				<span className="flex min-w-0 flex-1 items-center gap-3">
					{identity}
				</span>
			)}
			{children && <div className="shrink-0">{children}</div>}
		</li>
	);
}
