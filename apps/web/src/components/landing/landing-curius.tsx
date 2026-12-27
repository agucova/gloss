import { Link } from "@tanstack/react-router";

import { buttonVariants } from "@/components/ui/button";

import { LandingSection } from "./landing-section";

const STEPS = [
	"Add the Gloss extension and sign in.",
	"Press Connect Curius. If you aren't logged in there, it opens in another tab. Gloss never sees your password.",
	"Check that it found the right account, and choose who can see what you bring over.",
];

export function LandingCurius() {
	return (
		<LandingSection id="curius" title="Coming from Curius?">
			<div className="max-w-[60ch] text-body">
				<p>
					Bring your library with you: your pages, highlights, tags, notes and
					your own comments, and what you saved to read later. Your library on
					Curius stays as it is.
				</p>
				<p className="mt-3">
					You don't lose the people who stay. Recent highlights from people you
					follow on Curius still show up as you read.
				</p>
				<ol className="mt-5 list-decimal space-y-2 pl-5 marker:text-soft">
					{STEPS.map((step) => (
						<li className="pl-1" key={step}>
							{step}
						</li>
					))}
				</ol>
				<Link
					className={buttonVariants({
						className: "mt-6",
						size: "lg",
						variant: "outline",
					})}
					to="/connect/curius"
				>
					Connect Curius
				</Link>
				<p className="mt-4 text-meta text-soft">
					Gloss is an independent project. Curius doesn't run it.
				</p>
			</div>
		</LandingSection>
	);
}
