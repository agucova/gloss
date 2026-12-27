import type { ErrorComponentProps } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { Link } from "@tanstack/react-router";

import { Button } from "@/components/ui/button";

function Message({ title, children }: { title: string; children: ReactNode }) {
	return (
		<main className="flex min-h-[70svh] flex-col items-center justify-center px-6 text-center">
			<h1 className="text-[2rem] leading-[1.14] text-balance">{title}</h1>
			<div className="mt-3 max-w-[44ch] text-body text-soft">{children}</div>
		</main>
	);
}

export function NotFound() {
	return (
		<Message title="There's nothing here">
			The page may have moved, or the link may be wrong.{" "}
			<Link className="g-text-button" to="/">
				Go home
			</Link>
		</Message>
	);
}

export function RouteError({ error, reset }: ErrorComponentProps) {
	return (
		<Message title="Something went wrong">
			<p>Your highlights and bookmarks are safe. Try loading the page again.</p>
			{import.meta.env.DEV && (
				<pre className="mt-4 text-left whitespace-pre-wrap">
					{String(error)}
				</pre>
			)}
			<Button className="mt-5" onClick={reset} variant="outline">
				Try again
			</Button>
		</Message>
	);
}
