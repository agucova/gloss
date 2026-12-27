import { PublicHeader } from "@/components/public-header";

import { LandingCurius } from "./landing-curius";
import { LandingDemo } from "./landing-demo";
import { LandingFeatures } from "./landing-features";
import { LandingFooter } from "./landing-footer";
import { LandingHero } from "./landing-hero";
import { LandingOpen } from "./landing-open";

export function Landing() {
	return (
		<>
			<PublicHeader returnsHere={false} />
			<main className="mx-auto w-full max-w-page px-5 md:px-7">
				<LandingHero />
				<LandingDemo />
				<LandingFeatures />
				<LandingCurius />
				<LandingOpen />
			</main>
			<LandingFooter />
		</>
	);
}
