import type { ReactNode } from "react";

import { createFileRoute, Link } from "@tanstack/react-router";
import { useConvexAuth } from "convex/react";
import { useEffect, useState } from "react";

import type { StoreId } from "@/lib/stores";

import { PaperShell } from "@/components/landing/paper-shell";
import { LEAD, TEXT_LINK, TITLE } from "@/components/page";
import { buttonVariants } from "@/components/ui/button";
import { REPO_URL } from "@/lib/contact";
import { pingExtension } from "@/lib/extension-bridge";
import { isSettingUp } from "@/lib/onboarding";
import { detectStore, STORES } from "@/lib/stores";

export const Route = createFileRoute("/install")({
	component: InstallRoute,
	head: () => ({
		meta: [
			{ title: "Install · Gloss" },
			{
				name: "description",
				content:
					"Add the Gloss extension to Chrome, Edge, Brave, Arc or Firefox.",
			},
		],
	}),
});

const BROWSER: Record<StoreId, string> = {
	chrome: "Chrome",
	firefox: "Firefox",
};

function InstallRoute() {
	const { isAuthenticated } = useConvexAuth();
	const [detected] = useState(() => detectStore(navigator.userAgent));
	const [isInstalled, setIsInstalled] = useState(false);

	useEffect(() => {
		let cancelled = false;
		void (async () => {
			const present = await pingExtension();
			if (!cancelled) setIsInstalled(present);
		})();
		return () => {
			cancelled = true;
		};
	}, []);

	const store = detected ? STORES[detected] : null;
	const next = isAuthenticated && isSettingUp() ? "/welcome" : "/";

	return (
		<PaperShell>
			<div className="space-y-13">
				<header>
					<h1 className={TITLE}>
						{isInstalled ? "Gloss is installed" : "Add Gloss to your browser"}
					</h1>
					<p className={`mt-3 max-w-[52ch] ${LEAD}`}>
						{isInstalled
							? "Open something worth reading and select a sentence to mark it."
							: store
								? store.url
									? "Install it, sign in once, and highlight on any page."
									: `Gloss is coming to the ${store.name}. Until it is listed there, you can load it yourself with the steps below.`
								: "Gloss runs in Firefox and in Chrome, Edge, Brave, Arc and other Chromium browsers on a computer. Open this page in one of those to install it."}
					</p>
					{isInstalled ? (
						<PrimaryLink>
							<Link
								className={buttonVariants({ size: "lg" })}
								to={isAuthenticated ? next : "/login"}
							>
								{!isAuthenticated
									? "Sign in"
									: next === "/welcome"
										? "Continue setting up"
										: "Go to your homepage"}
							</Link>
						</PrimaryLink>
					) : (
						store?.url && (
							<PrimaryLink>
								<a
									className={buttonVariants({ size: "lg" })}
									href={store.url}
									rel="noopener noreferrer"
									target="_blank"
								>
									Add to {detected && BROWSER[detected]}
								</a>
							</PrimaryLink>
						)
					)}
				</header>

				<section aria-labelledby="stores">
					<h2
						className="font-display text-[1.375rem] leading-[1.28] font-medium"
						id="stores"
					>
						Browsers
					</h2>
					<ul className="mt-3 divide-y divide-rule border-y border-rule text-body">
						{Object.values(STORES).map(({ name, url }) => (
							<li
								className="flex items-center justify-between gap-4 py-3.5"
								key={name}
							>
								<span>{name}</span>
								{url ? (
									<a
										className={TEXT_LINK}
										href={url}
										rel="noopener noreferrer"
										target="_blank"
									>
										Install
									</a>
								) : (
									<span className="text-soft">Coming soon</span>
								)}
							</li>
						))}
					</ul>
				</section>

				<section aria-labelledby="unpacked">
					<h2
						className="font-display text-[1.375rem] leading-[1.28] font-medium"
						id="unpacked"
					>
						Load it yourself
					</h2>
					<p className="mt-2 max-w-[58ch] text-body">
						Gloss is{" "}
						<a
							className={TEXT_LINK}
							href={REPO_URL}
							rel="noopener noreferrer"
							target="_blank"
						>
							open source
						</a>
						. Building it needs Git and{" "}
						<a
							className={TEXT_LINK}
							href="https://bun.sh"
							rel="noopener noreferrer"
							target="_blank"
						>
							Bun
						</a>
						, and you repeat these steps to update.
					</p>

					<Steps
						defaultOpen={detected !== "firefox"}
						title="Chrome, Edge, Brave, Arc"
					>
						<li>
							Build the extension:
							<Command>{`git clone ${REPO_URL}\ncd gloss\nbun install\nbun run build:ext`}</Command>
						</li>
						<li>
							Open <Code>chrome://extensions</Code> and turn on Developer mode.
						</li>
						<li>
							Choose “Load unpacked” and select{" "}
							<Code>apps/extension/.output/chrome-mv3</Code>.
						</li>
					</Steps>
					<Steps
						defaultOpen={detected === "firefox"}
						title="Firefox 140 or later"
					>
						<li>
							Build the extension:
							<Command>{`git clone ${REPO_URL}\ncd gloss\nbun install\nbun run build:ext:firefox`}</Command>
						</li>
						<li>
							Open <Code>about:debugging#/runtime/this-firefox</Code>.
						</li>
						<li>
							Choose “Load Temporary Add-on” and select{" "}
							<Code>apps/extension/.output/firefox-mv2/manifest.json</Code>.
							Firefox removes it when you quit.
						</li>
					</Steps>
				</section>
			</div>
		</PaperShell>
	);
}

function PrimaryLink({ children }: { children: ReactNode }) {
	return <div className="mt-7">{children}</div>;
}

function Steps({
	title,
	defaultOpen,
	children,
}: {
	title: string;
	defaultOpen: boolean;
	children: ReactNode;
}) {
	return (
		<details className="mt-6 border-t border-rule pt-4" open={defaultOpen}>
			<summary className="g-label cursor-pointer">{title}</summary>
			<ol className="mt-3 list-decimal space-y-4 pl-5 text-body">{children}</ol>
		</details>
	);
}

function Code({ children }: { children: string }) {
	return (
		<code className="rounded-sm bg-wash px-1.5 py-0.5 font-mono text-[0.88em] break-all text-ink">
			{children}
		</code>
	);
}

function Command({ children }: { children: string }) {
	return (
		<pre className="mt-2 overflow-x-auto rounded-lg bg-wash px-4 py-3 font-mono text-[13px] leading-relaxed text-ink">
			<code>{children}</code>
		</pre>
	);
}
