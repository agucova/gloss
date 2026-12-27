import { Link } from "@tanstack/react-router";

import { CONTACT_EMAIL, REPO_URL } from "@/lib/contact";

const LINK =
	"inline-flex min-h-6 items-center underline-offset-[3px] hover:text-ink hover:underline";

export function LandingFooter() {
	return (
		<footer className="mx-auto w-full max-w-page px-5 pb-12 md:px-7">
			<nav
				aria-label="About Gloss"
				className="flex flex-wrap gap-x-6 gap-y-3 border-t border-rule pt-6 text-meta text-soft"
			>
				<Link className={LINK} to="/install">
					Install
				</Link>
				<Link className={LINK} to="/privacy">
					Privacy
				</Link>
				<Link className={LINK} to="/terms">
					Terms
				</Link>
				<a
					className={LINK}
					href={REPO_URL}
					rel="noopener noreferrer"
					target="_blank"
				>
					Source code
				</a>
				<a className={LINK} href={`mailto:${CONTACT_EMAIL}`}>
					Contact
				</a>
			</nav>
		</footer>
	);
}
