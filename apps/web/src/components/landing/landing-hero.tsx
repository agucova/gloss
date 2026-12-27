import type { CSSProperties } from "react";

import { personStyle } from "@gloss/dashboard/utils/person-color";
import { Link } from "@tanstack/react-router";

import { LEAD, TEXT_LINK } from "@/components/page";
import { buttonVariants } from "@/components/ui/button";
import { REPO_URL } from "@/lib/contact";
import { STORES } from "@/lib/stores";

import { FRIEND } from "./demo-highlights";

/** The title is marked the way a page would be: yours, then a friend's. */
export function LandingHero() {
	return (
		<section className="pt-10 pb-12 md:pt-20 md:pb-16">
			<h1 className="text-[clamp(2.75rem,8vw,5rem)] leading-[1.08] tracking-[-0.015em]">
				Read{" "}
				{/* Literata's line box is tall, so the fill is drawn to the letters. */}
				<mark className="mx-[-0.06em] bg-transparent bg-[linear-gradient(var(--own),var(--own))] bg-size-[100%_1.1em] bg-position-[0_82%] bg-no-repeat px-[0.06em] text-on-own">
					closely,
				</mark>{" "}
				<mark
					className="g-mark-friend decoration-[0.06em] underline-offset-[0.14em]"
					style={personStyle(FRIEND.color) as CSSProperties}
				>
					together.
				</mark>
			</h1>
			<p className={`mt-7 max-w-[46ch] ${LEAD}`}>
				Gloss lets you highlight any page on the web and write beside it. When a
				friend reads the same page, you see what each other marked.
			</p>
			<div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4">
				<Link className={buttonVariants({ size: "lg" })} to="/install">
					Get the extension
				</Link>
				<p className="text-body text-soft">
					{STORES.chrome.url
						? "For Chrome and Firefox."
						: "On Firefox now. Coming to the Chrome Web Store."}{" "}
					<a
						className={TEXT_LINK}
						href={REPO_URL}
						rel="noopener noreferrer"
						target="_blank"
					>
						Open source
					</a>
					.
				</p>
			</div>
		</section>
	);
}
