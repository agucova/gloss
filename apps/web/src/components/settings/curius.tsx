import type { FunctionReturnType } from "convex/server";

import { api } from "@convex/_generated/api";
import { pauseNotice, REFUSED_NOTICE } from "@gloss/curius/copy";
import { cn } from "@gloss/dashboard";
import { CatchBoundary, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Button, buttonVariants } from "@/components/ui/button";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { errorMessage } from "@/lib/errors";

type Connection = Extract<
	FunctionReturnType<typeof api.curius.getConnectionStatus>,
	{ connected: true }
>;

/** Curius is a separate service, so its trouble must not take Settings down. */
export function CuriusSettings() {
	return (
		<CatchBoundary errorComponent={LoadFailed} getResetKey={() => "curius"}>
			<CuriusSection />
		</CatchBoundary>
	);
}

function LoadFailed() {
	return (
		<section aria-labelledby="curius-heading" id="curius">
			<h2 className="text-base font-medium text-foreground" id="curius-heading">
				Curius
			</h2>
			<p className="mt-1 text-sm text-muted-foreground">
				These settings didn't load. Reload the page to try again. Everything you
				imported is still in Gloss.
			</p>
		</section>
	);
}

function CuriusSection() {
	const status = useQuery(api.curius.getConnectionStatus);
	const sectionRef = useRef<HTMLElement>(null);
	const isLoaded = status !== undefined;

	// Pause notices link to `/settings#curius`, and the browser looks for the
	// anchor before this section has rendered.
	useEffect(() => {
		if (isLoaded && window.location.hash === "#curius") {
			sectionRef.current?.scrollIntoView();
		}
	}, [isLoaded]);

	if (!status) return null;

	return (
		<section
			aria-labelledby="curius-heading"
			className="scroll-mt-8"
			id="curius"
			ref={sectionRef}
		>
			<h2 className="text-base font-medium text-foreground" id="curius-heading">
				Curius
			</h2>
			{status.connected ? (
				<Connected connection={status} />
			) : (
				<div className="mt-1 flex flex-col items-start gap-3 sm:flex-row sm:justify-between sm:gap-8">
					<p className="text-sm text-muted-foreground">
						Your pages and highlights come to Gloss, and your friends'
						highlights show up as you read.
					</p>
					<Link
						className={buttonVariants({ variant: "outline" })}
						to="/connect/curius"
					>
						Connect Curius
					</Link>
				</div>
			)}
		</section>
	);
}

function Connected({ connection }: { connection: Connection }) {
	const [open, setOpen] = useState<"missing" | "remove" | "disconnect">();
	const [starting, setStarting] = useState(false);
	const runImport = useMutation(api.curius.importAgain);
	const undoImport = useMutation(api.curius.undoImport);
	const disconnect = useMutation(api.curius.disconnect);

	const { sync, heldSaves, missing, importedCounts, undoing } = connection;
	const pause = pauseOf(sync);
	const isRefused = sync.state === "not_permitted";
	const isImporting = connection.lastImportStatus === "running";
	// An interrupted import resumes by itself, so asking again does nothing.
	const isWaiting = connection.lastImportStatus === "stalled";
	// Trying again can't help until they log in, or Gloss is updated.
	const cannotImport = pause?.cause === "login" || pause?.cause === "changed";
	const importLine = undoing
		? "Removing what you imported…"
		: describeImport(connection, cannotImport);
	const hasImports = importedCounts.pages + importedCounts.highlights > 0;
	const onOpenChange = (isOpen: boolean) => {
		if (!isOpen) setOpen(undefined);
	};

	async function importAgain() {
		setStarting(true);
		try {
			await runImport({});
		} catch (error) {
			toast.error(errorMessage(error, "Couldn't start the import."));
		} finally {
			setStarting(false);
		}
	}

	return (
		<div className="mt-1 space-y-4">
			<div
				aria-live="polite"
				className="space-y-1 text-sm text-muted-foreground"
			>
				<p>
					Connected as {connection.name}, @{connection.handle}.
					{!pause && !isRefused && !importLine && " Up to date."}
				</p>
				{importLine && <p>{importLine}</p>}
				{isRefused && <p>{REFUSED_NOTICE}</p>}
				{missing.length > 0 && !isImporting && !undoing && (
					<button
						className="rounded-sm text-foreground underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
						onClick={() => setOpen("missing")}
						type="button"
					>
						See what's missing
					</button>
				)}
			</div>

			{pause && <PauseDetails {...pause} />}
			{/* Off until Curius accepts saves from Gloss, and unmentioned till then. */}
			{connection.savingToCurius && (
				<SendNewSaves on={connection.sendNewSaves === true} />
			)}
			{heldSaves > 0 && <HeldSaves total={heldSaves} />}

			<div className="flex flex-wrap gap-2">
				<Button
					disabled={
						starting || isImporting || isWaiting || undoing || cannotImport
					}
					onClick={importAgain}
					size="sm"
					variant="outline"
				>
					Import again
				</Button>
				{hasImports && (
					<Button
						disabled={isImporting || undoing}
						onClick={() => setOpen("remove")}
						size="sm"
						variant="ghost"
					>
						Remove everything imported
					</Button>
				)}
				<Button onClick={() => setOpen("disconnect")} size="sm" variant="ghost">
					Disconnect
				</Button>
			</div>

			{/* A login that has ended is deleted, so there is none to mention. */}
			{pause?.cause !== "login" && (
				<p className="text-xs text-muted-foreground">
					Gloss keeps your Curius login session, encrypted, until you
					disconnect.
				</p>
			)}

			<Dialog
				onOpenChange={onOpenChange}
				open={open === "missing"}
				title="What didn't come over"
			>
				<MissingItems items={missing} total={connection.dropped ?? 0} />
			</Dialog>
			<ConfirmDialog
				confirmLabel="Remove"
				description={`This removes ${count(importedCounts.pages, "page")} and ${count(importedCounts.highlights, "highlight")} from Gloss. Anything you've since tagged, commented on or saved again stays. Your Curius library isn't touched.`}
				onConfirm={async () => {
					try {
						await undoImport({});
					} catch (error) {
						toast.error(errorMessage(error, "Couldn't remove your imports."));
						return false;
					}
				}}
				onOpenChange={onOpenChange}
				open={open === "remove"}
				title="Remove everything imported?"
			/>
			<ConfirmDialog
				confirmLabel="Disconnect"
				description={`This deletes Gloss's access to your Curius account. Your imported library stays in Gloss, and everything on Curius stays there. You'll stop seeing friends who are only on Curius.${unsentWarning(sync.waiting + heldSaves)}`}
				onConfirm={async () => {
					try {
						await disconnect({});
					} catch (error) {
						toast.error(errorMessage(error, "Couldn't disconnect Curius."));
						return false;
					}
				}}
				onOpenChange={onOpenChange}
				open={open === "disconnect"}
				title="Disconnect Curius?"
			/>
		</div>
	);
}

/** Null while syncing works. "not_permitted" is about saving, not reading. */
function pauseOf({ state, waiting, since }: Connection["sync"]) {
	if (state === "ok" || state === "not_permitted") return null;
	return { cause: state, waiting, since };
}

/** Stays for as long as the pause does, unlike the dismissible notices. */
function PauseDetails({
	cause,
	waiting,
	since,
}: NonNullable<ReturnType<typeof pauseOf>>) {
	const { text, link } = pauseNotice({ cause, waiting });
	const began = new Date(since).toLocaleString(undefined, {
		dateStyle: "medium",
		timeStyle: "short",
	});

	return (
		<div className="rounded-lg border border-border p-4 text-sm">
			<p className="text-foreground">{text}</p>
			<p className="mt-1 text-muted-foreground">
				Since {began}. Friends' highlights from Curius may be out of date.
			</p>
			{/* The other causes link back to this very section. */}
			{cause === "login" && (
				<Link
					className={cn(
						buttonVariants({ size: "sm", variant: "outline" }),
						"mt-3"
					)}
					to="/connect/curius"
				>
					{link.label}
				</Link>
			)}
		</div>
	);
}

function SendNewSaves({ on }: { on: boolean }) {
	const setSendNewSaves = useMutation(api.curius.setSendNewSaves);

	return (
		<div className="flex items-start gap-3">
			<input
				aria-describedby="curius-send-description"
				checked={on}
				className="mt-0.5 size-4 accent-foreground"
				id="curius-send"
				onChange={async (event) => {
					try {
						await setSendNewSaves({ on: event.target.checked });
					} catch (error) {
						toast.error(errorMessage(error, "Couldn't save that change."));
					}
				}}
				type="checkbox"
			/>
			<div>
				<label className="text-sm text-foreground" htmlFor="curius-send">
					New saves also go to Curius
				</label>
				<p
					className="text-xs text-muted-foreground"
					id="curius-send-description"
				>
					Anyone can see them there.
				</p>
			</div>
		</div>
	);
}

/** Saves too old to send without asking, since they'd look odd on Curius now. */
function HeldSaves({ total }: { total: number }) {
	const resolveHeld = useMutation(api.curius.resolveHeld);
	const [resolving, setResolving] = useState(false);

	async function resolve(send: boolean) {
		setResolving(true);
		try {
			await resolveHeld({ send });
		} catch (error) {
			toast.error(errorMessage(error, "Couldn't do that. Please try again."));
		} finally {
			setResolving(false);
		}
	}

	return (
		<div className="rounded-lg border border-border p-4 text-sm">
			<p className="text-foreground">
				{count(total, "older save")} didn't make it to Curius.
			</p>
			<div className="mt-3 flex flex-wrap gap-2">
				<Button
					disabled={resolving}
					onClick={() => resolve(true)}
					size="sm"
					variant="outline"
				>
					Send {total === 1 ? "it" : "them"}
				</Button>
				<Button
					disabled={resolving}
					onClick={() => resolve(false)}
					size="sm"
					variant="ghost"
				>
					Leave {total === 1 ? "it" : "them"} in Gloss
				</Button>
			</div>
		</div>
	);
}

const MISSING_REASONS = {
	address: "We couldn't read its address",
	empty: "The highlight was empty",
	comment: "Gloss doesn't import comments",
} as const;

function MissingItems({
	items,
	total,
}: {
	items: Connection["missing"];
	total: number;
}) {
	return (
		<>
			<ul className="divide-y divide-border/60">
				{items.map(({ url, reason }, index) => (
					// oxlint-disable-next-line react/no-array-index-key -- a fixed list whose addresses can repeat
					<li className="py-2 text-sm" key={index}>
						<p className="break-all text-foreground">{url || "No address"}</p>
						<p className="text-xs text-muted-foreground">
							{MISSING_REASONS[reason]}
						</p>
					</li>
				))}
			</ul>
			{total > items.length && (
				<p className="mt-3 text-xs text-muted-foreground">
					And {(total - items.length).toLocaleString()} more.
				</p>
			)}
		</>
	);
}

function count(value: number, noun: string) {
	return `${value.toLocaleString()} ${noun}${value === 1 ? "" : "s"}`;
}

function unsentWarning(waiting: number) {
	if (waiting === 0) return "";
	return waiting === 1
		? " 1 save that hasn't reached Curius won't be sent."
		: ` ${waiting.toLocaleString()} saves that haven't reached Curius won't be sent.`;
}

function describeImport(
	connection: Connection,
	cannotImport: boolean
): string | null {
	const pages = connection.linksProcessed ?? 0;
	const progress = connection.expectedLinks
		? `${pages.toLocaleString()} of ${count(connection.expectedLinks, "page")}`
		: count(pages, "page");
	const dropped = connection.dropped ?? 0;

	switch (connection.lastImportStatus) {
		case "running":
			return `Bringing over your library: ${progress}`;
		case "stalled":
			return `Your import paused at ${progress}. It will continue by itself.`;
		case "failed":
			return describeFailure(pages, connection.lastImportError, cannotImport);
		case "completed":
			return dropped > 0
				? `Your library is here, except ${count(dropped, "thing")}.`
				: null;
		default:
			return null;
	}
}

function describeFailure(
	pages: number,
	cause: string | undefined,
	cannotImport: boolean
) {
	const outcome =
		pages > 0
			? `The import stopped at ${count(pages, "page")}. Those are in Gloss.`
			: "The last import didn't bring anything over.";
	// The pause notice below says what has to happen first.
	if (cannotImport) return outcome;
	if (cause === "login") {
		return `${outcome} Log in to Curius again, then import again.`;
	}
	return `${outcome} ${pages > 0 ? "Importing again picks up the rest." : "You can import again."}`;
}
