import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

const PASSKEY_PROMPT_DISMISSED_KEY = "gloss:passkey-prompt-dismissed";

export function PasskeyPrompt() {
	const { data: session } = authClient.useSession();
	const [visible, setVisible] = useState(false);
	const [isAdding, setIsAdding] = useState(false);
	// Depend on the user id rather than the session object: `useSession`
	// returns a fresh object on every poll, so keying the effect on it
	// re-runs the passkey lookup and stacks a new reveal timer each time.
	const userId = session?.user?.id;

	useEffect(() => {
		if (!userId) {
			setVisible(false);
			return;
		}

		if (localStorage.getItem(PASSKEY_PROMPT_DISMISSED_KEY)) {
			return;
		}

		// Both the in-flight lookup and the reveal timer have to be
		// cancellable: the effect re-runs on sign-out and on user change, and
		// a timer that outlives either would surface the prompt over a page
		// that no longer has a session to add a passkey to.
		let cancelled = false;
		let timer: ReturnType<typeof setTimeout> | undefined;

		void (async () => {
			try {
				const result = await authClient.passkey.listUserPasskeys();
				if (cancelled) return;
				// Someone who already has a passkey has nothing to be prompted about.
				if (result?.data && result.data.length > 0) return;
				timer = setTimeout(() => setVisible(true), 1500);
			} catch {
				// A failed lookup is not evidence the user needs a passkey, so
				// stay silent rather than prompting on incomplete information.
			}
		})();

		return () => {
			cancelled = true;
			if (timer !== undefined) clearTimeout(timer);
		};
	}, [userId]);

	const handleAddPasskey = async () => {
		setIsAdding(true);
		try {
			const result = await authClient.passkey.addPasskey();
			if (result?.error) {
				const err = result.error as {
					message?: string | { message?: string };
					code?: string;
					statusText?: string;
				};
				const rawMessage =
					typeof err.message === "string" ? err.message : err.message?.message;
				toast.error(
					rawMessage ?? err.code ?? err.statusText ?? "Failed to add passkey."
				);
			} else {
				toast.success("Passkey added successfully!");
				setVisible(false);
			}
		} catch {
			toast.error("Failed to add passkey. Please try again.");
		} finally {
			setIsAdding(false);
		}
	};

	const handleDismiss = () => {
		localStorage.setItem(PASSKEY_PROMPT_DISMISSED_KEY, "true");
		setVisible(false);
	};

	useEffect(() => {
		if (!visible) return;
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") handleDismiss();
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [visible]);

	if (!visible) {
		return null;
	}

	return (
		<div
			aria-labelledby="passkey-prompt-title"
			className="fixed right-4 bottom-4 left-4 z-50 mx-auto max-w-sm animate-in duration-300 fade-in slide-in-from-bottom-4 sm:left-auto"
			role="dialog"
		>
			<div className="rounded-xl border border-border bg-background p-4 shadow-lg">
				<div className="flex items-start gap-3">
					<div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted">
						<KeyIcon className="size-5 text-muted-foreground" />
					</div>
					<div className="flex-1">
						<h3
							className="text-sm font-medium text-foreground"
							id="passkey-prompt-title"
						>
							Add a passkey for faster login
						</h3>
						<p className="mt-1 text-xs leading-relaxed text-muted-foreground">
							Use Face ID, Touch ID, or your device PIN to sign in instantly
							next time.
						</p>
						<div className="mt-3 flex gap-2">
							<Button
								className="h-8 rounded-lg text-xs"
								disabled={isAdding}
								onClick={handleAddPasskey}
								size="sm"
							>
								{isAdding ? "Adding..." : "Add passkey"}
							</Button>
							<Button
								className="h-8 rounded-lg text-xs"
								disabled={isAdding}
								onClick={handleDismiss}
								size="sm"
								variant="ghost"
							>
								Don't ask again
							</Button>
						</div>
					</div>
					<button
						aria-label="Dismiss and don't ask again"
						className="text-muted-foreground transition-colors hover:text-foreground"
						onClick={handleDismiss}
						type="button"
					>
						<XIcon className="size-4" />
					</button>
				</div>
			</div>
		</div>
	);
}

function KeyIcon({ className }: { className?: string }) {
	return (
		<svg
			className={className}
			fill="none"
			stroke="currentColor"
			strokeLinecap="round"
			strokeLinejoin="round"
			strokeWidth="2"
			viewBox="0 0 24 24"
		>
			<title>Passkey</title>
			<circle cx="7.5" cy="15.5" r="5.5" />
			<path d="m21 2-9.6 9.6" />
			<path d="m15.5 7.5 3 3L22 7l-3-3" />
		</svg>
	);
}

function XIcon({ className }: { className?: string }) {
	return (
		<svg
			className={className}
			fill="none"
			stroke="currentColor"
			strokeLinecap="round"
			strokeLinejoin="round"
			strokeWidth="2"
			viewBox="0 0 24 24"
		>
			<title>Close</title>
			<path d="M18 6 6 18" />
			<path d="m6 6 12 12" />
		</svg>
	);
}
