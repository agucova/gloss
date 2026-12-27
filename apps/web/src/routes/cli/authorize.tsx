import type { Id } from "@convex/_generated/dataModel";

import { api } from "@convex/_generated/api";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import Loader from "@/components/loader";
import { LEAD, Page, TEXT_LINK, TITLE } from "@/components/page";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/errors";
import { requireSession } from "@/lib/require-session";

type Search = { request?: string };

export const Route = createFileRoute("/cli/authorize")({
	validateSearch: (search: Record<string, unknown>): Search => ({
		request: typeof search.request === "string" ? search.request : undefined,
	}),
	beforeLoad: requireSession,
	component: CliAuthorizePage,
	head: () => ({ meta: [{ title: "Authorize the CLI · Gloss" }] }),
});

function CliAuthorizePage() {
	const { request } = Route.useSearch();
	if (!request) {
		return (
			<Frame>
				<h1 className={TITLE}>Nothing to authorize</h1>
				<p className={`mt-3 ${LEAD}`}>
					Run <Command /> in your terminal to connect the CLI, or{" "}
					<Link className={TEXT_LINK} to="/">
						go home
					</Link>
					.
				</p>
			</Frame>
		);
	}
	return <PendingRequest requestId={request as Id<"cliAuthPending">} />;
}

function PendingRequest({ requestId }: { requestId: Id<"cliAuthPending"> }) {
	const pending = useQuery(api.cliAuth.getPendingRequest, { requestId });
	const approveRequest = useMutation(api.cliAuth.approveRequest);
	const denyRequest = useMutation(api.cliAuth.denyRequest);
	const [submitting, setSubmitting] = useState<null | "approve" | "deny">(null);
	const [remaining, setRemaining] = useState<number | null>(null);

	useEffect(() => {
		if (pending?.status !== "pending" || !pending.expiresAt) return;
		const { expiresAt } = pending;
		const tick = () => {
			setRemaining(Math.max(0, expiresAt - Date.now()));
		};
		tick();
		const id = setInterval(tick, 1000);
		return () => clearInterval(id);
	}, [pending]);

	if (pending === undefined) {
		return (
			<Frame>
				<Loader />
			</Frame>
		);
	}

	if (pending.status !== "pending") {
		return (
			<Frame>
				<h1 className={TITLE}>
					{pending.status === "expired"
						? "This request has expired"
						: pending.status === "approved"
							? "This request was already approved"
							: "Request not found"}
				</h1>
				<p className={`mt-3 ${LEAD}`}>
					Return to your terminal and run <Command /> again to start a fresh
					request.
				</p>
			</Frame>
		);
	}

	const handleApprove = async () => {
		setSubmitting("approve");
		try {
			const { redirectUrl } = await approveRequest({ requestId });
			window.location.replace(redirectUrl);
		} catch (err) {
			toast.error(errorMessage(err, "Couldn't approve this request."));
			setSubmitting(null);
		}
	};

	const handleDeny = async () => {
		setSubmitting("deny");
		try {
			const { redirectUrl } = await denyRequest({ requestId });
			window.location.replace(redirectUrl);
		} catch (err) {
			toast.error(errorMessage(err, "Couldn't deny this request."));
			setSubmitting(null);
		}
	};

	const seconds = remaining === null ? null : Math.floor(remaining / 1000);

	return (
		<Frame>
			<h1 className={TITLE}>Let the Gloss command line read your library?</h1>
			<p className={`mt-3 ${LEAD}`}>
				The Gloss command line, on this computer, is asking to read what you can
				see in Gloss.
			</p>

			<ul className="mt-6 list-disc space-y-1.5 pl-5 text-body marker:text-soft">
				<li>Your highlights, comments, saved pages and tags</li>
				<li>Highlights your friends share with you</li>
				<li className="font-semibold">
					It can't add, change or delete anything
				</li>
			</ul>

			<div className="mt-7 flex gap-2">
				<Button
					disabled={submitting !== null}
					onClick={handleApprove}
					size="lg"
					type="button"
				>
					{submitting === "approve" && <Loader className="size-4" inline />}
					Allow
				</Button>
				<Button
					disabled={submitting !== null}
					onClick={handleDeny}
					size="lg"
					type="button"
					variant="outline"
				>
					{submitting === "deny" && <Loader className="size-4" inline />}
					Don't allow
				</Button>
			</div>
			<p className="mt-4 text-meta text-soft">
				You can take this back in settings at any time.
				{seconds !== null && seconds > 0 && (
					<>
						{" "}
						This request expires in {Math.floor(seconds / 60)}:
						{String(seconds % 60).padStart(2, "0")}.
					</>
				)}
			</p>
		</Frame>
	);
}

function Frame({ children }: { children: React.ReactNode }) {
	return <Page className="max-w-[560px]">{children}</Page>;
}

function Command() {
	return (
		<code className="rounded-sm bg-wash px-1.5 py-0.5 font-mono text-[0.85em] text-ink">
			gloss auth login
		</code>
	);
}
