import { Link, useLocation } from "@tanstack/react-router";

import { Logo } from "./logo";
import { buttonVariants } from "./ui/button";

interface PublicHeaderProps {
	/** Come back to this page after signing in, rather than starting out. */
	returnsHere?: boolean;
}

/** Shown to signed-out visitors on pages that are readable without an account. */
export function PublicHeader({ returnsHere = true }: PublicHeaderProps) {
	const here = useLocation({ select: ({ href }) => href });

	return (
		<header>
			<div className="mx-auto flex h-16 w-full max-w-page items-center justify-between px-5 md:px-7">
				<Link aria-label="Gloss home" className="rounded-sm text-ink" to="/">
					<Logo className="h-7 w-auto" />
				</Link>
				<Link
					className={buttonVariants({ variant: "outline" })}
					search={returnsHere ? { returnTo: here } : {}}
					to="/login"
				>
					Sign in
				</Link>
			</div>
		</header>
	);
}
