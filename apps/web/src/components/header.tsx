import { api } from "@convex/_generated/api";
import { SearchField } from "@gloss/dashboard";
import { Link, useLocation } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { Search } from "lucide-react";

import { Logo } from "./logo";
import UserMenu from "./user-menu";

const NAV_ITEMS = [
	{ to: "/", label: "Home", within: ["/"] },
	{
		to: "/library",
		label: "Library",
		within: ["/library", "/read-later", "/tags"],
	},
	{ to: "/friends", label: "People", within: ["/friends"] },
] as const;

/** Where the search field is. Elsewhere there is a link to it. */
const SEARCHABLE = ["/", "/library", "/read-later"];

export default function Header() {
	const path = useLocation({ select: ({ pathname }) => pathname });
	const requests = useQuery(api.friendships.listPending)?.length ?? 0;
	const canSearch = SEARCHABLE.includes(path);

	return (
		<header className="mx-auto flex w-full max-w-page flex-wrap items-center gap-x-3 gap-y-2 px-5 pt-3 md:gap-x-6 md:px-7 md:pt-5">
			<Link className="-ml-1.5 shrink-0 rounded-md" to="/">
				<Logo className="h-6 w-auto -translate-y-0.5 md:h-7" />
			</Link>
			<nav
				aria-label="Main"
				className="flex flex-1 gap-2.5 sm:gap-3.5 md:gap-5"
			>
				{NAV_ITEMS.map(({ to, label, within }) => (
					<Link
						aria-current={
							within.some((route) => route === path) ? "page" : undefined
						}
						className="flex min-h-11 items-center gap-1.5 rounded-md text-body text-soft hover:text-ink aria-[current=page]:font-semibold aria-[current=page]:text-ink"
						key={to}
						to={to}
					>
						{label}
						{to === "/friends" && requests > 0 && (
							<span className="rounded-full bg-act px-1.5 text-xs font-semibold text-on-act tabular-nums">
								{requests > 99 ? "99+" : requests}
								<span className="sr-only"> waiting for a reply</span>
							</span>
						)}
					</Link>
				))}
			</nav>
			{canSearch ? (
				<div className="order-last w-full md:order-none md:w-[290px]">
					{/* A search belongs to the page it was typed on, and is cleared with
 it. */}
					<SearchField key={path} />
				</div>
			) : (
				<Link
					aria-label="Search"
					className="g-icon-button max-md:hidden"
					title="Search"
					to="/"
				>
					<Search aria-hidden="true" className="size-[18px]" />
				</Link>
			)}
			<UserMenu />
		</header>
	);
}
