import { api } from "@convex/_generated/api";
import { Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { Clock, Library, type LucideIcon, Users } from "lucide-react";

import { Logo } from "./logo";
import { ModeToggle } from "./mode-toggle";
import UserMenu from "./user-menu";

const FOCUS_RING =
	"rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring";

const NAV_ITEMS = [
	{ to: "/read-later", label: "Read later", icon: Clock },
	{ to: "/library", label: "Library", icon: Library },
	{ to: "/friends", label: "Friends", icon: Users },
] as const;

interface NavLinkProps {
	to: (typeof NAV_ITEMS)[number]["to"];
	icon: LucideIcon;
	label: string;
	/** Muted figure after the label, e.g. the number of waiting requests. */
	count?: number;
	countLabel?: string;
}

function NavLink({
	to,
	icon: Icon,
	label,
	count = 0,
	countLabel,
}: NavLinkProps) {
	return (
		<Link
			activeProps={{ className: "text-foreground" }}
			className={`flex h-9 items-center gap-1.5 px-2 text-sm whitespace-nowrap transition-colors hover:text-foreground ${FOCUS_RING}`}
			inactiveProps={{ className: "text-muted-foreground" }}
			to={to}
		>
			<Icon aria-hidden="true" className="size-4" />
			<span className="sr-only sm:not-sr-only">{label}</span>
			{count > 0 && (
				<span className="text-xs text-muted-foreground tabular-nums">
					{count}
					<span className="sr-only"> {countLabel}</span>
				</span>
			)}
		</Link>
	);
}

export default function Header() {
	const pending = useQuery(api.friendships.listPending);

	return (
		<header className="bg-background">
			<div className="mx-auto flex h-14 w-full max-w-page items-center justify-between gap-2 px-4 sm:px-6">
				<div className="flex min-w-0 items-center gap-1 sm:gap-4">
					<Link className={`text-foreground ${FOCUS_RING}`} to="/">
						<Logo className="h-6 w-auto" />
					</Link>
					<nav aria-label="Main" className="flex items-center sm:gap-1">
						{NAV_ITEMS.map((item) => (
							<NavLink
								key={item.to}
								{...item}
								{...(item.to === "/friends" && {
									count: pending?.length,
									countLabel: "waiting for a reply",
								})}
							/>
						))}
					</nav>
				</div>
				<div className="flex shrink-0 items-center gap-1 sm:gap-2">
					<ModeToggle />
					<UserMenu />
				</div>
			</div>
		</header>
	);
}
