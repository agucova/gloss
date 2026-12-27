import type { ReactNode } from "react";

import { useConvexAuth } from "convex/react";

import { LandingFooter } from "@/components/landing/landing-footer";
import { Page } from "@/components/page";
import { PublicHeader } from "@/components/public-header";

/**
 * Frame for the reading pages (install, legal). Signed-in people already have
 * the app header, so only visitors get this one.
 */
export function PaperShell({ children }: { children: ReactNode }) {
	const { isAuthenticated } = useConvexAuth();

	return (
		<>
			{!isAuthenticated && <PublicHeader returnsHere={false} />}
			<Page className="max-w-[680px]">{children}</Page>
			<LandingFooter />
		</>
	);
}
