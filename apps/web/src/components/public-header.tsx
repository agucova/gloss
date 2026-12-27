import { Link, useLocation } from "@tanstack/react-router";

import { Logo } from "./logo";
import { buttonVariants } from "./ui/button";

const FOCUS_RING =
	"rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Shown to signed-out visitors on pages that are readable without an account. */
export function PublicHeader() {
	const returnTo = useLocation({ select: ({ href }) => href });

	return (
		<header className="bg-background">
			<div className="mx-auto flex h-14 w-full max-w-page items-center justify-between px-4 sm:px-6">
				<Link className={`text-foreground ${FOCUS_RING}`} to="/">
					<Logo className="h-6 w-auto" />
				</Link>
				<Link
					className={buttonVariants({ variant: "outline" })}
					search={{ returnTo }}
					to="/login"
				>
					Sign in
				</Link>
			</div>
		</header>
	);
}
