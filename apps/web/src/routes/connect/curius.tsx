import type { FunctionReturnType } from "convex/server";
import type { ReactNode } from "react";

import { api } from "@convex/_generated/api";
import {
	createFileRoute,
	Link,
	Navigate,
	useNavigate,
} from "@tanstack/react-router";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import type { CuriusStart, CuriusStartOptions } from "@/lib/extension-bridge";

import Loader from "@/components/loader";
import { LEAD, Page, TEXT_LINK, TITLE } from "@/components/page";
import { Button, buttonVariants } from "@/components/ui/button";
import { errorMessage } from "@/lib/errors";
import {
	pingExtension,
	sendToExtension,
	startCurius,
} from "@/lib/extension-bridge";
import { isSettingUp, markWelcomeDone } from "@/lib/onboarding";
import { requireSession } from "@/lib/require-session";
import { convex } from "@/utils/api";

export const Route = createFileRoute("/connect/curius")({
	component: ConnectCuriusPage,
	beforeLoad: requireSession,
	head: () => ({ meta: [{ title: "Connect Curius · Gloss" }] }),
	// Leaving without confirming means no. After confirming, nothing is pending.
	onLeave: () => void abandon().catch(() => {}),
});

/** How long the extension waits for someone to log in to Curius. */
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
/** How long the account may take to show up once the login was handed over. */
const ARRIVAL_MS = 20 * 1000;
/** An account that goes away for longer than this has expired. */
const GONE_MS = 2000;

const AUDIENCES = [
	{ value: "private", label: "Only me" },
	{ value: "friends", label: "Gloss friends" },
	{ value: "public", label: "Anyone" },
] as const;
type Audience = (typeof AUDIENCES)[number]["value"];

/** The one fewer people are in. `AUDIENCES` runs from fewest to most. */
function narrower(a: Audience, b: Audience): Audience {
	return AUDIENCES.find(({ value }) => value === a || value === b)?.value ?? a;
}

type CuriusStatus = FunctionReturnType<typeof api.curius.getConnectionStatus>;
type PendingCurius = NonNullable<
	FunctionReturnType<typeof api.curius.getPending>
>;

type Step =
	| CuriusStart
	| "start"
	| "starting"
	| "confirming"
	| "switch"
	| "timed_out";

/** Stop waiting for a login, and delete the one our server may hold. */
async function abandon() {
	void sendToExtension({ type: "CURIUS_CANCEL" });
	await convex.mutation(api.curius.cancelConnect, {});
}

function ConnectCuriusPage() {
	const { isAuthenticated } = useConvexAuth();
	const signedIn = isAuthenticated ? {} : "skip";
	const me = useQuery(api.users.getMe, signedIn);
	const status = useQuery(api.curius.getConnectionStatus, signedIn);
	const pending = useQuery(api.curius.getPending, signedIn);
	const [hasExtension, setHasExtension] = useState<boolean | null>(null);
	// Nothing contacts Curius until a click moves this on.
	const [step, setStep] = useState<Step>("start");

	// The account can arrive before or after the extension's own answer.
	if (pending && step !== "confirming") setStep("confirming");

	const hasPending = Boolean(pending);
	const isConnected = status?.connected === true;
	const needsLogin = isConnected && status.sync?.state === "login";
	const neededLogin = useRef(needsLogin);

	useEffect(() => {
		let cancelled = false;
		void (async () => {
			const present = await pingExtension();
			if (!cancelled) setHasExtension(present);
		})();
		return () => {
			cancelled = true;
		};
	}, []);

	// They logged in on Curius's page, and the old connection works again.
	useEffect(() => {
		if (neededLogin.current && isConnected && !needsLogin) {
			setStep((current) => (current === "waiting" ? "reconnected" : current));
		}
		neededLogin.current = needsLogin;
	}, [isConnected, needsLogin]);

	useEffect(() => {
		let delay: number;
		if (step === "waiting") delay = LOGIN_WINDOW_MS;
		else if (step === "sent") delay = ARRIVAL_MS;
		else if (step === "confirming" && !hasPending) delay = GONE_MS;
		else return;
		const timer = setTimeout(() => setStep("timed_out"), delay);
		return () => clearTimeout(timer);
	}, [step, hasPending]);

	async function start(options?: CuriusStartOptions) {
		// First, while this still counts as part of the click.
		const started = startCurius(options);
		setStep("starting");
		setStep(await started);
	}

	async function leave(next: Step) {
		try {
			await abandon();
			setStep(next);
		} catch (error) {
			toast.error(errorMessage(error, "Couldn't cancel. Please try again."));
		}
	}

	if (
		me === undefined ||
		status === undefined ||
		pending === undefined ||
		hasExtension === null
	) {
		return <Loader />;
	}
	if (!me?.username) {
		return (
			<Navigate
				replace
				search={{ returnTo: "/connect/curius" }}
				to="/u/setup"
			/>
		);
	}

	if (pending) {
		return (
			<Confirm
				onCancel={() => void leave("start")}
				onSwitch={() => void leave("switch")}
				pending={pending}
				status={status}
			/>
		);
	}

	if (!hasExtension) {
		return (
			<Screen
				action={
					<Link className={buttonVariants({ size: "lg" })} to="/welcome">
						Get the extension
					</Link>
				}
				title="Bring your Curius library"
			>
				The extension connects Gloss to your Curius account, so you'll need it
				first.
			</Screen>
		);
	}

	const connect = (
		<Button onClick={() => void start()} size="lg">
			Connect Curius
		</Button>
	);
	const tryAgain = (
		<Button onClick={() => void start()} size="lg">
			Try again
		</Button>
	);

	switch (step) {
		case "start":
			return needsLogin ? (
				<Screen
					action={connect}
					note={<SharingNotice />}
					title="Connect Curius again"
				>
					<p>
						@{status.handle} is no longer logged in to Curius, so syncing is
						paused. Your saves are safe in Gloss.
					</p>
				</Screen>
			) : (
				<Screen
					action={connect}
					note={<SharingNotice />}
					title="Bring your Curius library"
				>
					<p>
						Your pages and highlights come to Gloss, and your friends'
						highlights show up as you read. Your library there stays as it is.
					</p>
					{isConnected && (
						<p className="mt-3 text-ink">
							You're connected as @{status.handle}.
						</p>
					)}
				</Screen>
			);
		case "confirming":
			// Confirmed, cancelled or expired: the next step is on its way.
			return <Loader />;
		case "starting":
		case "sent":
			return (
				<Screen
					action={
						<Button
							onClick={() => void leave("start")}
							size="lg"
							variant="outline"
						>
							Cancel
						</Button>
					}
					title="Looking for your Curius account…"
				>
					<Loader className="size-5" inline />
				</Screen>
			);
		case "waiting":
			return (
				<Screen
					action={
						<Button
							onClick={() => void leave("start")}
							size="lg"
							variant="outline"
						>
							Cancel
						</Button>
					}
					title="Log in to Curius"
				>
					Curius is open in another tab. We'll carry on here once you're in.
				</Screen>
			);
		case "switch":
			return (
				<Screen
					action={
						<Button
							onClick={() => void start({ switchAccount: true })}
							size="lg"
						>
							Connect Curius
						</Button>
					}
					note={<SharingNotice />}
					title="Use a different account"
				>
					<p>
						Gloss has deleted that login. Connect again, and Curius opens in
						another tab. Log out there and into the account you want.
					</p>
				</Screen>
			);
		case "taken":
			return (
				<Screen
					action={
						<Button
							onClick={() => void start({ switchAccount: true })}
							size="lg"
						>
							Use a different account
						</Button>
					}
					title="That Curius account is connected to another Gloss account"
				>
					Disconnect it there first, or use a different Curius account.
				</Screen>
			);
		case "reconnected":
			return (
				<Reconnected handle={status.connected ? status.handle : undefined} />
			);
		case "login":
			return (
				<Screen action={tryAgain} title="Curius didn't accept that login">
					Log in to Curius again in another tab, then come back here.
				</Screen>
			);
		case "signed_out":
			return (
				<Screen action={tryAgain} title="Sign in to the extension">
					Open Gloss from your browser's toolbar and sign in, then try again.
				</Screen>
			);
		case "private_window":
			return (
				<Screen title="This needs an ordinary window">
					The Gloss extension doesn't connect accounts from private windows.
					Open this page in an ordinary window and connect there.
				</Screen>
			);
		case "timed_out":
			return (
				<Screen
					action={connect}
					note={<SharingNotice />}
					title="This took a while, so we stopped"
				>
					<p>Nothing was kept.</p>
				</Screen>
			);
		case "failed":
			return (
				<Screen action={tryAgain} title="The extension couldn't connect">
					Check that it's up to date, then reload this page and try again.
				</Screen>
			);
		case "unreachable":
			return (
				<Screen action={tryAgain} title="Curius isn't answering">
					Your library there is fine. Try again in a few minutes.
				</Screen>
			);
		case "changed":
			return (
				<Screen
					action={
						<Link className={buttonVariants({ size: "lg" })} to="/">
							Back to Gloss
						</Link>
					}
					title="Gloss needs an update to read Curius"
				>
					Your library there is fine. Check back soon.
				</Screen>
			);
	}
}

/** What pressing Connect does: that click hands over the login. */
function SharingNotice() {
	return (
		<p>
			This shares your Curius login with Gloss to find your account. We keep it
			only if you confirm on the next screen, and then until you disconnect.{" "}
			<a className={TEXT_LINK} href="/privacy" rel="noopener" target="_blank">
				Privacy policy
			</a>
		</p>
	);
}

function Reconnected({ handle }: { handle?: string }) {
	const navigate = useNavigate();
	const importAgain = useMutation(api.curius.importAgain);

	async function run() {
		try {
			await importAgain({});
			void navigate({ to: "/" });
		} catch (error) {
			toast.error(errorMessage(error, "Couldn't start the import."));
		}
	}

	return (
		<Screen
			action={
				<div className="flex gap-2">
					<Link className={buttonVariants({ size: "lg" })} to="/">
						Back to Gloss
					</Link>
					<Button onClick={() => void run()} size="lg" variant="outline">
						Import again
					</Button>
				</div>
			}
			title="Curius is connected"
		>
			{handle && `You're connected as @${handle}. `}Import again to bring over
			anything new.
		</Screen>
	);
}

function Confirm({
	pending: { handle, name, counts },
	status,
	onCancel,
	onSwitch,
}: {
	pending: PendingCurius;
	status: CuriusStatus;
	onCancel: () => void;
	onSwitch: () => void;
}) {
	const navigate = useNavigate();
	const settings = useQuery(api.users.getSettings);

	if (!settings) return <Loader />;

	const previous =
		status.connected && status.handle !== handle ? status.handle : null;

	return (
		<Page className="max-w-[560px] max-sm:-mt-4">
			<FocusedHeading>Is this you?</FocusedHeading>
			<p className="mt-2 text-body">
				<span className="font-semibold wrap-anywhere">{name || handle}</span>
				{`, @${handle} on Curius. `}
				<button
					className="g-text-button min-h-6"
					onClick={onSwitch}
					type="button"
				>
					Not you?
				</button>
			</p>
			{previous && (
				<p className="mt-2 text-body">
					You're connected as @{previous}. Switch to @{handle}? What you've
					imported stays.
				</p>
			)}

			<ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-body text-soft">
				<Count many="pages" one="page" value={counts.pages} />
				{counts.highlights !== null && (
					<Count many="highlights" one="highlight" value={counts.highlights} />
				)}
				<Count many="to read" one="to read" value={counts.toRead} />
			</ul>

			<ImportForm
				canSave={status.savingToCurius === true}
				defaultAudience={narrower(
					settings.bookmarksVisibility,
					settings.highlightsVisibility
				)}
				savesArePrivate={
					settings.bookmarksVisibility === "private" &&
					settings.highlightsVisibility === "private"
				}
				onCancel={onCancel}
				onStarted={() => {
					const next = isSettingUp() ? "/welcome" : "/";
					if (next === "/") markWelcomeDone();
					void navigate({ to: next });
				}}
				savesByDefault={!status.connected || (status.sendNewSaves ?? true)}
			/>
		</Page>
	);
}

function ImportForm({
	defaultAudience,
	savesArePrivate,
	canSave,
	savesByDefault,
	onCancel,
	onStarted,
}: {
	defaultAudience: Audience;
	/** Whether everything they save starts as "Only me". */
	savesArePrivate: boolean;
	/** Whether Gloss can save to Curius at all right now. */
	canSave: boolean;
	savesByDefault: boolean;
	onCancel: () => void;
	onStarted: () => void;
}) {
	const confirmConnect = useMutation(api.curius.confirmConnect);
	const [audience, setAudience] = useState(defaultAudience);
	const [sendNewSaves, setSendNewSaves] = useState(savesByDefault);
	const [isConnecting, setIsConnecting] = useState(false);

	async function connect() {
		setIsConnecting(true);
		try {
			await confirmConnect({
				visibility: audience,
				...(canSave && { sendNewSaves }),
			});
		} catch (error) {
			setIsConnecting(false);
			toast.error(errorMessage(error, "Couldn't connect. Please try again."));
			return;
		}
		onStarted();
	}

	return (
		<>
			<div className="mt-3.5 border-t border-rule pt-3.5">
				<label className="g-label block" htmlFor="import-audience">
					Who can see the pages and highlights you bring over
				</label>
				<select
					aria-describedby="import-audience-hint"
					className="g-field mt-2 h-11 text-base sm:max-w-64 md:text-body"
					id="import-audience"
					onChange={(event) => setAudience(event.target.value as Audience)}
					value={audience}
				>
					{AUDIENCES.map(({ value, label }) => (
						<option key={value} value={value}>
							{label}
						</option>
					))}
				</select>
				<p className="mt-2 text-meta text-soft" id="import-audience-hint">
					This includes your tags and your own comments. Notes on pages stay
					private.
				</p>
			</div>

			{/* Above the switch and the button, so it's read before pressing. */}
			<div className="mt-3.5 space-y-2 border-t border-rule pt-3.5 text-meta text-soft">
				<p>
					<span className="font-semibold text-ink">
						Gloss stays connected to your Curius until you disconnect.
					</span>{" "}
					Its server keeps your login session, encrypted, and never sees your
					password. It's used only to{" "}
					{canSave
						? "read your library and your friends' activity, to add what you save in Gloss and, when you ask, to remove what it added"
						: "read your library and your friends' activity"}
					. Disconnecting deletes it.
				</p>
				<p>
					People who follow you on Curius can see that you're on Gloss, unless
					your profile is private.
				</p>
			</div>

			{canSave && (
				<div className="mt-3.5 flex items-start justify-between gap-5 border-t border-rule pt-3.5">
					<div>
						<label className="g-label" htmlFor="send-new-saves">
							New saves also go to your Curius
						</label>
						<p className="mt-1 text-meta text-soft" id="send-new-saves-hint">
							{savesArePrivate
								? "Your saves are set to Only me, so nothing goes there unless you choose."
								: "Anyone can see them there. You can leave Curius out of any save."}
						</p>
					</div>
					<input
						aria-checked={sendNewSaves}
						aria-describedby="send-new-saves-hint"
						checked={sendNewSaves}
						className="g-switch"
						id="send-new-saves"
						onChange={(event) => setSendNewSaves(event.target.checked)}
						role="switch"
						type="checkbox"
					/>
				</div>
			)}

			<div className="mt-4 flex gap-2 sm:mt-6">
				<Button
					className="flex-1 sm:flex-none"
					disabled={isConnecting}
					onClick={() => void connect()}
					size="lg"
				>
					{isConnecting && <Loader className="size-4" inline />}
					Connect and import
				</Button>
				<Button
					disabled={isConnecting}
					onClick={onCancel}
					size="lg"
					variant="ghost"
				>
					Cancel
				</Button>
			</div>
			{!canSave && (
				<p className="mt-3 text-meta text-soft">
					New saves stay in Gloss. Keep using Curius for anything you want
					there.
				</p>
			)}
		</>
	);
}

/** Takes focus, because this screen replaces another without a click. */
function FocusedHeading({ children }: { children: string }) {
	const ref = useRef<HTMLHeadingElement>(null);
	useEffect(() => ref.current?.focus(), []);
	return (
		<h1 className={`${TITLE} outline-none`} ref={ref} tabIndex={-1}>
			{children}
		</h1>
	);
}

function Count({
	value,
	one,
	many,
}: {
	value: number;
	one: string;
	many: string;
}) {
	return (
		<li>
			<span className="font-semibold text-ink tabular-nums">
				{value.toLocaleString()}
			</span>{" "}
			{value === 1 ? one : many}
		</li>
	);
}

function Screen({
	title,
	children,
	action,
	note,
}: {
	title: string;
	children: ReactNode;
	action?: ReactNode;
	/** Beside the action, for what pressing it does. */
	note?: ReactNode;
}) {
	return (
		<Page className="max-w-[640px]">
			<div aria-live="polite">
				<h1 className={TITLE}>{title}</h1>
				<div className={`mt-3 ${LEAD}`}>{children}</div>
			</div>
			{action && (
				<div className="mt-7 flex flex-col items-start gap-x-5 gap-y-4 sm:flex-row">
					<div className="shrink-0">{action}</div>
					{note && <div className="max-w-[46ch] text-body">{note}</div>}
				</div>
			)}
		</Page>
	);
}
