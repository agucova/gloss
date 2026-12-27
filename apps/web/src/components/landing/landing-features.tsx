import { LandingSection } from "./landing-section";

const FEATURES = [
	{
		title: "Highlight a sentence",
		body: "Select it and press Highlight. It's there when you come back, and in your library with the page it came from.",
	},
	{
		title: "Write beside it",
		body: "Comment on anything you highlight. Friends can answer it in the margin, next to the words it's about.",
	},
	{
		title: "See what friends marked",
		body: "Open a page a friend has read and their underlines are already there. Your homepage shows what they marked lately.",
	},
	{
		title: "Choose who sees it",
		body: "Every highlight and saved page has its own audience: only you, your Gloss friends, or anyone.",
	},
];

export function LandingFeatures() {
	return (
		<LandingSection id="features" title="What it does">
			<dl className="grid gap-x-10 gap-y-8 sm:grid-cols-2">
				{FEATURES.map(({ title, body }) => (
					<div key={title}>
						<dt className="font-display text-xl leading-[1.3] font-medium">
							{title}
						</dt>
						<dd className="mt-1.5 text-body text-soft">{body}</dd>
					</div>
				))}
			</dl>
		</LandingSection>
	);
}
