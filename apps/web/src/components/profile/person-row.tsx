import type { ReactNode } from "react";

import { cn } from "@gloss/dashboard";
import { Link } from "@tanstack/react-router";

import { Avatar } from "@/components/ui/avatar";

interface PersonRowProps {
	person: {
		/** Their Gloss account, or `curius:<id>`. */
		_id: string;
		name: string;
		username?: string | null;
		image?: string | null;
	};
	/** Replaces the username line. */
	detail?: string;
	/** Beside the name, or under it on narrow screens. */
	aside?: ReactNode;
	children?: ReactNode;
	/** Puts wide controls under the name on phones, so it stays readable. */
	stacks?: boolean;
}

export function PersonRow({
	person,
	detail,
	aside,
	children,
	stacks = false,
}: PersonRowProps) {
	const subtitle = detail ?? (person.username && `@${person.username}`);
	const identity = (
		<>
			<Avatar image={person.image} name={person.name} personId={person._id} />
			<span className="min-w-0">
				<span className="block truncate text-body font-semibold text-ink group-hover:underline group-hover:underline-offset-[3px]">
					{person.name}
				</span>
				{subtitle && (
					<span className="block truncate text-meta text-soft">{subtitle}</span>
				)}
			</span>
		</>
	);

	return (
		<li
			className={cn(
				"grid min-h-16 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 border-b border-rule py-3",
				aside && "md:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_auto]"
			)}
		>
			{person.username ? (
				<Link
					className="group flex min-w-0 items-center gap-4 rounded-sm"
					params={{ username: person.username }}
					to="/u/$username"
				>
					{identity}
				</Link>
			) : (
				<span className="flex min-w-0 items-center gap-4">{identity}</span>
			)}
			{aside && (
				<div className="min-w-0 text-meta text-soft max-md:col-span-2 max-md:row-start-2 max-md:pl-12">
					{aside}
				</div>
			)}
			{children && (
				<div
					className={cn(
						"shrink-0",
						stacks && "max-sm:col-span-2 max-sm:row-start-2 max-sm:pl-12"
					)}
				>
					{children}
				</div>
			)}
		</li>
	);
}
