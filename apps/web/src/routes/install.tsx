import type { ReactNode } from "react";

import { createFileRoute, Link } from "@tanstack/react-router";
import { useConvexAuth } from "convex/react";
import { useEffect, useState } from "react";

import type { StoreId } from "@/lib/stores";

import { PaperShell } from "@/components/landing/paper-shell";
import { REPO_URL } from "@/lib/contact";
import { pingExtension } from "@/lib/extension-bridge";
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

	return (
		<PaperShell>
			<div className="flex flex-col gap-14">
				<header className="flex flex-col items-start gap-5">
					<h1 className="font-display text-[clamp(2.25rem,5vw,3.5rem)] leading-[1.08] tracking-[-0.015em]">
						{isInstalled ? "Gloss is installed." : "Add Gloss to your browser."}
					</h1>
					<p className="max-w-[52ch] text-base leading-relaxed text-landing-ink-muted">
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
							<Link to={isAuthenticated ? "/" : "/login"}>
								{isAuthenticated ? "Go to your homepage" : "Sign in"}
							</Link>
						</PrimaryLink>
					) : (
						store?.url && (
							<PrimaryLink>
								<a href={store.url} rel="noopener noreferrer" target="_blank">
									Add to {detected && BROWSER[detected]}
								</a>
							</PrimaryLink>
						)
					)}
				</header>

				<section aria-labelledby="stores">
					<h2 className="font-display text-2xl" id="stores">
						Browsers
					</h2>
					<ul className="mt-4 divide-y divide-landing-rule border-y border-landing-rule text-[15px]">
						{Object.values(STORES).map(({ name, url }) => (
							<li
								className="flex items-center justify-between gap-4 py-3.5"
								key={name}
							>
								<span>{name}</span>
								{url ? (
									<a
										className="underline underline-offset-4"
										href={url}
										rel="noopener noreferrer"
										target="_blank"
									>
										Install
									</a>
								) : (
									<span className="text-landing-ink-muted">Coming soon</span>
								)}
							</li>
						))}
					</ul>
				</section>

				<section aria-labelledby="unpacked">
					<h2 className="font-display text-2xl" id="unpacked">
						Load it yourself
					</h2>
					<p className="mt-3 max-w-[58ch] text-[15px] leading-relaxed text-landing-ink-muted">
						Gloss is{" "}
						<a
							className="text-landing-ink underline underline-offset-4"
							href={REPO_URL}
							rel="noopener noreferrer"
							target="_blank"
						>
							open source
						</a>
						. Building it needs Git and{" "}
						<a
							className="text-landing-ink underline underline-offset-4"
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
	return (
		<div className="[&>a]:inline-flex [&>a]:bg-highlight-own [&>a]:px-5 [&>a]:py-3.5 [&>a]:text-[15px] [&>a]:font-medium [&>a]:text-[#2b2724] [&>a]:transition-opacity [&>a]:hover:opacity-90">
			{children}
		</div>
	);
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
		<details
			className="mt-6 border-t border-landing-rule pt-4"
			open={defaultOpen}
		>
			<summary className="cursor-pointer text-[15px] font-medium">
				{title}
			</summary>
			<ol className="mt-4 flex list-decimal flex-col gap-4 pl-5 text-[15px] leading-relaxed text-landing-ink-muted">
				{children}
			</ol>
		</details>
	);
}

function Code({ children }: { children: string }) {
	return (
		<code className="bg-landing-surface-2 px-1.5 py-0.5 font-mono text-[0.88em] break-all text-landing-ink">
			{children}
		</code>
	);
}

function Command({ children }: { children: string }) {
	return (
		<pre className="mt-2 overflow-x-auto bg-landing-surface-2 px-4 py-3 font-mono text-[13px] leading-relaxed text-landing-ink">
			<code>{children}</code>
		</pre>
	);
}
