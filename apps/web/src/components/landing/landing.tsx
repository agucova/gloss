import { LandingBanner } from "./landing-banner";
import { LandingDemo } from "./landing-demo";
import { LandingFeatures } from "./landing-features";
import { LandingFooter } from "./landing-footer";
import { LandingGallery } from "./landing-gallery";
import { LandingHero } from "./landing-hero";
import { LandingTopBar } from "./landing-top-bar";

export function Landing() {
	return (
		<div
			className="min-h-svh w-full bg-landing-surface text-landing-ink"
			style={{ colorScheme: "light" }}
		>
			<div className="mx-auto flex w-full max-w-[1440px] flex-col">
				<LandingBanner />
				<LandingTopBar />
				<main className="flex flex-col">
					<LandingHero />
					<LandingDemo />
					<LandingFeatures />
					<LandingGallery />
				</main>
				<LandingFooter />
			</div>
		</div>
	);
}
