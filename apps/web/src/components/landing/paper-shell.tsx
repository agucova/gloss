import type { CSSProperties, ReactNode } from "react";

import { Link } from "@tanstack/react-router";
import { useConvexAuth } from "convex/react";

import { Logo } from "@/components/logo";

/** Re-points the landing palette at the app's theme, dark mode included. */
const APP_PALETTE = {
	"--landing-surface": "var(--background)",
	"--landing-surface-2": "var(--muted)",
	"--landing-ink": "var(--foreground)",
	"--landing-ink-muted": "var(--muted-foreground)",
	"--landing-ink-subtle": "var(--muted-foreground)",
	"--landing-rule": "var(--border)",
} as CSSProperties;

/**
 * Frame for the reading pages (install, legal). Visitors get the landing's
 * paper look and its logo; signed-in people already have the app header, so
 * the page follows their theme and leaves the logo out.
 */
export function PaperShell({ children }: { children: ReactNode }) {
	const { isAuthenticated } = useConvexAuth();

	return (
		<div
			className="min-h-svh w-full bg-landing-surface text-landing-ink"
			style={isAuthenticated ? APP_PALETTE : { colorScheme: "light" }}
		>
			<main className="mx-auto flex w-full max-w-[720px] flex-col px-6 py-12 sm:px-10 sm:py-16">
				{!isAuthenticated && (
					<Link
						aria-label="Gloss home"
						className="mb-16 flex items-center gap-2.5 self-start"
						to="/"
					>
						<Logo className="h-6 w-6" variant="mark" />
						<span className="text-[17px] font-medium tracking-[-0.01em]">
							Gloss
						</span>
					</Link>
				)}
				{children}
			</main>
		</div>
	);
}
