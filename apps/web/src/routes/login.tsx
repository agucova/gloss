import type { ReactNode } from "react";

import { api } from "@convex/_generated/api";
import { useForm } from "@tanstack/react-form";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useConvexAuth, useQuery } from "convex/react";
import { KeyRound, Mail } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { toast } from "sonner";
import z from "zod";

import Loader from "@/components/loader";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { nextOnboardingStep } from "@/lib/onboarding";
import { sanitizeReturnTo } from "@/lib/return-to";
import { signInErrorMessage } from "@/lib/sign-in-errors";
import { isReturningFromSignIn } from "@/lib/sign-in-return";

// Either static guard is enough on its own to drop the dev impersonation
// panel from a production bundle.
const DevImpersonationPanel =
	import.meta.env.VITE_DEV_IMPERSONATION === "true" && !import.meta.env.PROD
		? lazy(() =>
				import("@/components/dev-impersonation-panel").then((m) => ({
					default: m.DevImpersonationPanel,
				}))
			)
		: null;

/** How long to wait for a returning sign-in to turn into a session. */
const SIGN_IN_TIMEOUT_MS = 10_000;

interface LoginSearch {
	returnTo?: string;
	error?: string;
}

export const Route = createFileRoute("/login")({
	component: LoginPage,
	validateSearch: (search: Record<string, unknown>): LoginSearch => ({
		returnTo: typeof search.returnTo === "string" ? search.returnTo : undefined,
		error: typeof search.error === "string" ? search.error : undefined,
	}),
	head: () => ({ meta: [{ title: "Sign in · Gloss" }] }),
});

function LoginPage() {
	const navigate = useNavigate({ from: "/login" });
	const search = Route.useSearch();
	const returnTo = sanitizeReturnTo(search.returnTo, window.location.origin);
	const { isAuthenticated, isLoading } = useConvexAuth();
	const profile = useQuery(api.users.getMe, isAuthenticated ? {} : "skip");
	const [isFinishing, setIsFinishing] = useState(
		isReturningFromSignIn && !search.error
	);

	useEffect(() => {
		if (!isFinishing) return;
		const timer = setTimeout(() => setIsFinishing(false), SIGN_IN_TIMEOUT_MS);
		return () => clearTimeout(timer);
	}, [isFinishing]);

	// Every way of signing in ends here, so this is the one place that decides
	// where someone goes next. `undefined` means the profile is still loading.
	useEffect(() => {
		if (!isAuthenticated || profile === undefined) return;
		if (!profile?.username) {
			// Everything else assumes a username, so that comes first.
			void navigate({
				to: "/u/setup",
				search: { returnTo: returnTo ?? undefined },
				replace: true,
			});
			return;
		}
		if (returnTo) {
			window.location.replace(returnTo);
			return;
		}
		void navigate({ to: nextOnboardingStep(profile), replace: true });
	}, [isAuthenticated, profile, navigate, returnTo]);

	if (isLoading || isAuthenticated || isFinishing) {
		return (
			<main className="flex min-h-svh flex-col items-center justify-center">
				<Loader className="size-5 text-muted-foreground" inline />
				<output className="sr-only">Signing you in</output>
			</main>
		);
	}

	return <SignIn error={search.error} returnTo={returnTo} />;
}

function SignIn({
	error,
	returnTo,
}: {
	error?: string;
	returnTo: string | null;
}) {
	// Which methods this deployment has credentials for. Undefined while
	// loading, during which no provider button is offered.
	const capabilities = useQuery(api.auth.getAuthCapabilities);
	const [sentTo, setSentTo] = useState<string | null>(null);
	const [busy, setBusy] = useState<"google" | "apple" | "passkey" | null>(null);

	// Success, failure and cancellation all come back to this page. Better-Auth
	// appends its own `error` code.
	const callback = new URL("/login", window.location.origin);
	if (returnTo) callback.searchParams.set("returnTo", returnTo);
	const callbackURL = callback.toString();

	useEffect(() => {
		// Returning with the browser's back button restores this page as it was
		// left, spinner included.
		const onPageShow = (event: PageTransitionEvent) => {
			if (event.persisted) setBusy(null);
		};
		window.addEventListener("pageshow", onPageShow);
		return () => window.removeEventListener("pageshow", onPageShow);
	}, []);

	async function signInWith(provider: "google" | "apple") {
		setBusy(provider);
		try {
			const result = await authClient.signIn.social({
				provider,
				callbackURL,
				errorCallbackURL: callbackURL,
			});
			// On success the browser is already navigating to the provider.
			if (!result.error) return;
		} catch {
			// Reported below.
		}
		toast.error("Couldn't reach the sign-in service. Please try again.");
		setBusy(null);
	}

	async function signInWithPasskey() {
		setBusy("passkey");
		try {
			const result = await authClient.signIn.passkey();
			const code = (result?.error as { code?: string } | null | undefined)
				?.code;
			// Dismissing the browser's prompt is not an error worth reporting.
			if (result?.error && code !== "AUTH_CANCELLED") {
				toast.error("That passkey didn't work. Try an email link instead.");
			}
		} catch {
			toast.error("That passkey didn't work. Try an email link instead.");
		} finally {
			setBusy(null);
		}
	}

	if (sentTo) {
		return (
			<Frame>
				<div className="text-center">
					<div className="mx-auto mb-6 flex size-14 items-center justify-center rounded-full bg-muted">
						<Mail aria-hidden="true" className="size-6 text-muted-foreground" />
					</div>
					<h1 className="text-lg font-medium tracking-tight text-foreground">
						Check your email
					</h1>
					<p className="mt-2 text-sm leading-relaxed text-muted-foreground">
						We sent a sign-in link to{" "}
						<span className="break-all text-foreground">{sentTo}</span>. Open it
						in this browser within 10 minutes.
					</p>
					<button
						className="mt-6 text-sm text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground"
						onClick={() => setSentTo(null)}
						type="button"
					>
						Use another address or method
					</button>
				</div>
			</Frame>
		);
	}

	return (
		<Frame>
			<div className="mb-8 flex flex-col items-center text-center">
				<Link aria-label="Gloss home" to="/">
					<Logo className="mb-4 h-10 w-auto text-foreground" />
				</Link>
				<h1 className="text-sm leading-relaxed text-muted-foreground">
					Sign in, or create an account
				</h1>
			</div>

			{error && (
				<p
					className="mb-6 rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm text-foreground"
					role="alert"
				>
					{signInErrorMessage(error)}
				</p>
			)}

			{(capabilities?.google || capabilities?.apple) && (
				<>
					<div className="space-y-3">
						{capabilities.google && (
							<ProviderButton
								icon={<GoogleIcon className="size-4" />}
								isBusy={busy === "google"}
								isDisabled={busy !== null}
								label="Continue with Google"
								onClick={() => void signInWith("google")}
							/>
						)}
						{capabilities.apple && (
							<ProviderButton
								icon={<AppleIcon className="size-4" />}
								isBusy={busy === "apple"}
								isDisabled={busy !== null}
								label="Continue with Apple"
								onClick={() => void signInWith("apple")}
							/>
						)}
					</div>
					<div className="my-6 flex items-center gap-3 text-xs text-muted-foreground">
						<span className="h-px flex-1 bg-border" />
						or
						<span className="h-px flex-1 bg-border" />
					</div>
				</>
			)}

			{capabilities?.magicLink && (
				<MagicLinkForm callbackURL={callbackURL} onSent={setSentTo} />
			)}

			<Button
				className="mt-3 h-10 w-full gap-2 rounded-lg text-sm font-normal"
				disabled={busy !== null}
				onClick={() => void signInWithPasskey()}
				variant="ghost"
			>
				{busy === "passkey" ? (
					<Loader className="size-4" inline />
				) : (
					<KeyRound />
				)}
				Use a passkey
			</Button>

			<p className="mt-8 text-center text-xs leading-relaxed text-muted-foreground">
				By continuing you agree to the{" "}
				<Link className="underline underline-offset-2" to="/terms">
					Terms
				</Link>{" "}
				and{" "}
				<Link className="underline underline-offset-2" to="/privacy">
					Privacy Policy
				</Link>
				.
			</p>

			{DevImpersonationPanel && (
				<Suspense fallback={null}>
					<DevImpersonationPanel />
				</Suspense>
			)}
		</Frame>
	);
}

function Frame({ children }: { children: ReactNode }) {
	return (
		<main className="flex min-h-svh flex-col items-center justify-center px-6 py-16">
			<div className="w-full max-w-sm">{children}</div>
		</main>
	);
}

function ProviderButton({
	label,
	icon,
	isBusy,
	isDisabled,
	onClick,
}: {
	label: string;
	icon: ReactNode;
	isBusy: boolean;
	isDisabled: boolean;
	onClick: () => void;
}) {
	return (
		<Button
			className="h-10 w-full gap-3 rounded-lg text-sm font-medium"
			disabled={isDisabled}
			onClick={onClick}
			variant="outline"
		>
			{isBusy ? <Loader className="size-4" inline /> : icon}
			{label}
		</Button>
	);
}

function MagicLinkForm({
	callbackURL,
	onSent,
}: {
	callbackURL: string;
	onSent: (email: string) => void;
}) {
	const form = useForm({
		defaultValues: {
			email: "",
		},
		onSubmit: async ({ value }) => {
			const email = value.email.trim();
			const result = await authClient.signIn.magicLink({
				email,
				callbackURL,
				errorCallbackURL: callbackURL,
			});
			if (result?.error) {
				toast.error(
					result.error.message ??
						"We couldn't send that email. Wait a minute and try again."
				);
				return;
			}
			onSent(email);
		},
		validators: {
			onSubmit: z.object({
				email: z.email("Enter a valid email address"),
			}),
		},
	});

	return (
		<form
			className="space-y-4"
			onSubmit={(e) => {
				e.preventDefault();
				e.stopPropagation();
				form.handleSubmit();
			}}
		>
			<div className="space-y-2">
				<Label
					className="text-xs font-normal text-muted-foreground"
					htmlFor="email"
				>
					Email
				</Label>
				<form.Field name="email">
					{(field) => (
						<>
							<Input
								autoComplete="email"
								className="h-10 rounded-lg text-sm"
								id="email"
								name={field.name}
								onBlur={field.handleBlur}
								onChange={(e) => field.handleChange(e.target.value)}
								placeholder="you@example.com"
								type="email"
								value={field.state.value}
							/>
							{field.state.meta.errors[0]?.message && (
								<p className="mt-1 text-xs text-destructive" role="alert">
									{field.state.meta.errors[0].message}
								</p>
							)}
						</>
					)}
				</form.Field>
			</div>

			<form.Subscribe>
				{(state) => (
					<Button
						className="h-10 w-full rounded-lg text-sm"
						disabled={!state.canSubmit || state.isSubmitting}
						type="submit"
					>
						{state.isSubmitting ? "Sending" : "Email me a sign-in link"}
					</Button>
				)}
			</form.Subscribe>
		</form>
	);
}

// Icons

function GoogleIcon({ className }: { className?: string }) {
	return (
		<svg className={className} fill="currentColor" viewBox="0 0 24 24">
			<title>Google</title>
			<path
				d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
				fill="#4285F4"
			/>
			<path
				d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
				fill="#34A853"
			/>
			<path
				d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
				fill="#FBBC05"
			/>
			<path
				d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
				fill="#EA4335"
			/>
		</svg>
	);
}

function AppleIcon({ className }: { className?: string }) {
	return (
		<svg className={className} fill="currentColor" viewBox="0 0 24 24">
			<title>Apple</title>
			<path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M13 3.5c.73-.83 1.94-1.46 2.94-1.5.13 1.17-.34 2.35-1.04 3.19-.69.85-1.83 1.51-2.95 1.42-.15-1.15.41-2.35 1.05-3.11z" />
		</svg>
	);
}
