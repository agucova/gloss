import type { ErrorComponentProps } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { Link } from "@tanstack/react-router";

import { Button } from "@/components/ui/button";

function Message({ title, children }: { title: string; children: ReactNode }) {
	return (
		<main className="flex min-h-[70svh] flex-col items-center justify-center px-6 text-center">
			<h1 className="text-lg font-medium text-foreground">{title}</h1>
			<div className="mt-2 max-w-[44ch] text-sm leading-relaxed text-muted-foreground">
				{children}
			</div>
		</main>
	);
}

export function NotFound() {
	return (
		<Message title="There's nothing here">
			The page may have moved, or the link may be wrong.{" "}
			<Link className="text-foreground underline underline-offset-4" to="/">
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
