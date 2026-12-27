import { Link } from "@tanstack/react-router";

import { TEXT_LINK } from "@/components/page";
import { REPO_URL } from "@/lib/contact";

import { LandingSection } from "./landing-section";

export function LandingOpen() {
	return (
		<LandingSection id="open-source" title="Open source, and yours to take">
			<ul className="max-w-[60ch] list-disc space-y-3 pl-5 text-body marker:text-soft">
				<li className="pl-1">
					<a
						className={TEXT_LINK}
						href={REPO_URL}
						rel="noopener noreferrer"
						target="_blank"
					>
						All of the code
					</a>{" "}
					is public under the{" "}
					<span className="whitespace-nowrap">AGPL-3.0</span>. Read it, change
					it, or run your own.
				</li>
				<li className="pl-1">
					Download everything you've made as one file, or delete your account,
					whenever you like.
				</li>
				<li className="pl-1">
					To find highlights on a page you open, the extension sends a short
					code made from its address, not the address itself, from version
					0.2.1. We don't keep it.{" "}
					<Link className={TEXT_LINK} to="/privacy">
						Privacy policy
					</Link>
				</li>
				<li className="pl-1">
					No ads, and we don't sell your data or train models on it.
				</li>
				<li className="pl-1">
					A command line and an MCP server come with the code, so your own tools
					can search your library. They can only read.
				</li>
			</ul>
		</LandingSection>
	);
}
