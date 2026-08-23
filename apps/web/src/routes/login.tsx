import { api } from "@convex/_generated/api";
import { useForm } from "@tanstack/react-form";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { lazy, Suspense, useEffect, useState } from "react";
import { toast } from "sonner";
import z from "zod";

// Only allow relative, same-origin paths for returnTo to avoid open redirects.
function sanitizeReturnTo(raw: string | null): string | null {
	if (!raw) return null;
	if (!raw.startsWith("/") || raw.startsWith("//")) return null;
	return raw;
}

import Loader from "@/components/loader";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { hasCompletedWelcome } from "@/lib/onboarding";

// Dev impersonation panel — two static guards, either enough on its own to
// tree-shake the panel module out of the prod bundle:
//   1. VITE_DEV_IMPERSONATION must be "true" (set only in dev .env)
//   2. Vite must NOT be in production mode
// Both halves become compile-time constants; when either is false Rollup
// evaluates the ternary to null and drops the dynamic import, which in turn
// makes dev-impersonation-panel.tsx unreferenced across modules.
const DevImpersonationPanel =
	import.meta.env.VITE_DEV_IMPERSONATION === "true" && !import.meta.env.PROD
		? lazy(() =>
				import("@/components/dev-impersonation-panel").then((m) => ({
					default: m.DevImpersonationPanel,
				}))
			)
		: null;

export const Route = createFileRoute("/login")({
	component: RouteComponent,
});

function RouteComponent() {
	const navigate = useNavigate({ from: "/login" });

	// Get error from URL search params (optional, for OAuth error callbacks)
	const urlParams = new URLSearchParams(window.location.search);
	const error = urlParams.get("error");
	const returnTo = sanitizeReturnTo(urlParams.get("returnTo"));
	const { data: session, isPending } = authClient.useSession();
	// Which sign-in methods this deployment is provisioned for. A provider
	// without credentials is not registered server-side and answers
	// `/sign-in/social` with 404, so offering its button would hand the user
	// a dead end on their very first action. `undefined` while the query is
	// in flight; treat that as "not yet known" and withhold the buttons.
	const authCapabilities = useQuery(api.auth.getAuthCapabilities);
	const profile = useQuery(api.users.getMe);
	const [magicLinkSent, setMagicLinkSent] = useState(false);
	const [socialLoading, setSocialLoading] = useState<string | null>(null);
	const [passkeyLoading, setPasskeyLoading] = useState(false);

	// Where a signed-in visitor belongs. Someone arriving here for the first
	// time has no username and has not seen the welcome step, which is what
	// offers the Curius import and the extension install — landing them on an
	// empty dashboard instead skips the whole migration path. Returning users
	// go straight to their dashboard.
	useEffect(() => {
		if (!session?.user) return;

		if (returnTo) {
			window.location.replace(returnTo);
			return;
		}

		// `undefined` while the profile query is in flight; routing on it would
		// send a returning user through setup.
		if (profile === undefined) return;

		if (!profile?.username) {
			navigate({ to: "/u/setup" });
			return;
		}
		if (!hasCompletedWelcome()) {
			navigate({ to: "/welcome" });
			return;
		}
		navigate({ to: "/" });
	}, [session, profile, navigate, returnTo]);

	// Show error toast from OAuth callback
	useEffect(() => {
		if (error) {
			const errorMessages: Record<string, string> = {
				auth_failed: "Authentication failed. Please try again.",
				access_denied: "Access was denied. Please try again.",
				magic_link_failed: "Magic link expired or invalid. Please try again.",
				magic_link_expired: "Magic link has expired. Please request a new one.",
			};
			toast.error(errorMessages[error] ?? "Something went wrong.");
		}
	}, [error]);

	if (isPending) {
		return (
			<div className="flex min-h-[calc(100vh-4rem)] items-center justify-center">
				<Loader />
			</div>
		);
	}

	const callbackURL = `${window.location.origin}${returnTo ?? "/"}`;
	const errorCallbackURL = returnTo
		? `${window.location.origin}/login?error=auth_failed&returnTo=${encodeURIComponent(returnTo)}`
		: `${window.location.origin}/login?error=auth_failed`;

	const handleSocialLogin = async (provider: "google" | "apple") => {
		setSocialLoading(provider);
		try {
			await authClient.signIn.social({
				provider,
				callbackURL,
				errorCallbackURL,
			});
		} catch {
			toast.error("Failed to connect. Please try again.");
			setSocialLoading(null);
		}
	};

	const handlePasskeyLogin = async () => {
		setPasskeyLoading(true);
		try {
			const result = await authClient.signIn.passkey();
			if (result?.error) {
				const err = result.error as {
					message?: string;
					code?: string;
					statusText?: string;
				};
				toast.error(
					err.message ??
						err.code ??
						err.statusText ??
						"Passkey authentication failed."
				);
			} else if (returnTo) {
				window.location.replace(returnTo);
			} else {
				navigate({ to: "/" });
			}
		} catch {
			toast.error("Passkey authentication failed. Please try again.");
		} finally {
			setPasskeyLoading(false);
		}
	};

	if (magicLinkSent) {
		return (
			<div className="flex min-h-[calc(100vh-4rem)] flex-col items-center justify-center px-6 py-16">
				<div className="relative w-full max-w-sm text-center">
					<div className="mb-6 flex justify-center">
						<div className="flex size-16 items-center justify-center rounded-full bg-muted">
							<MailIcon className="size-8 text-muted-foreground" />
						</div>
					</div>
					<h1 className="text-lg font-medium tracking-tight text-foreground">
						Check your email
					</h1>
					<p className="mt-2 text-sm leading-relaxed text-muted-foreground">
						We sent you a magic link to sign in. The link expires in 10 minutes.
					</p>
					<button
						className="mt-6 text-sm text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground"
						onClick={() => setMagicLinkSent(false)}
						type="button"
					>
						Use a different method
					</button>
				</div>
			</div>
		);
	}

	return (
		<div className="flex min-h-[calc(100vh-4rem)] flex-col items-center justify-center px-6 py-16">
			{/* Subtle warm glow behind the form */}
			<div
				aria-hidden="true"
				className="pointer-events-none absolute top-1/3 h-72 w-72 rounded-full bg-amber-100/30 blur-3xl dark:bg-amber-500/5"
			/>

			<div className="relative w-full max-w-sm">
				{/* Header */}
				<div className="mb-10 flex flex-col items-center">
					<Logo className="mb-4 h-10 w-auto text-foreground" />
					<p className="text-sm leading-relaxed text-muted-foreground">
						Capture what resonates
					</p>
				</div>

				{/* Social Login Buttons — only those the backend can serve */}
				{(authCapabilities?.google || authCapabilities?.apple) && (
					<div className="space-y-3">
						{authCapabilities.google && (
							<Button
								className="h-10 w-full gap-3 rounded-lg text-sm font-normal"
								disabled={socialLoading !== null}
								onClick={() => handleSocialLogin("google")}
								type="button"
								variant="outline"
							>
								{socialLoading === "google" ? (
									<Loader className="size-4" inline />
								) : (
									<GoogleIcon className="size-4" />
								)}
								Continue with Google
							</Button>
						)}
						{authCapabilities.apple && (
							<Button
								className="h-10 w-full gap-3 rounded-lg text-sm font-normal"
								disabled={socialLoading !== null}
								onClick={() => handleSocialLogin("apple")}
								type="button"
								variant="outline"
							>
								{socialLoading === "apple" ? (
									<Loader className="size-4" inline />
								) : (
									<AppleIcon className="size-4" />
								)}
								Continue with Apple
							</Button>
						)}
					</div>
				)}

				{/* Divider — only meaningful when something sits above it */}
				{(authCapabilities?.google || authCapabilities?.apple) && (
					<div className="relative my-8">
						<div className="absolute inset-0 flex items-center">
							<span className="w-full border-t border-border" />
						</div>
						<div className="relative flex justify-center text-xs">
							<span className="bg-background px-3 text-muted-foreground">
								or
							</span>
						</div>
					</div>
				)}

				{/* Magic Link Form */}
				{authCapabilities?.magicLink && (
					<MagicLinkForm
						callbackURL={callbackURL}
						onSuccess={() => setMagicLinkSent(true)}
					/>
				)}

				{/* Passkey Login */}
				<div className="mt-6 border-t border-border pt-6">
					<Button
						className="h-10 w-full gap-3 rounded-lg text-sm font-normal"
						disabled={passkeyLoading}
						onClick={handlePasskeyLogin}
						type="button"
						variant="ghost"
					>
						{passkeyLoading ? (
							<Loader className="size-4" inline />
						) : (
							<KeyIcon className="size-4" />
						)}
						Sign in with passkey
					</Button>
				</div>

				{/* Dev impersonation panel — compile-time stripped in prod builds */}
				{DevImpersonationPanel && (
					<Suspense fallback={null}>
						<DevImpersonationPanel />
					</Suspense>
				)}
			</div>
		</div>
	);
}

function MagicLinkForm({
	callbackURL,
	onSuccess,
}: {
	callbackURL: string;
	onSuccess: () => void;
}) {
	const form = useForm({
		defaultValues: {
			email: "",
		},
		onSubmit: async ({ value }) => {
			const result = await authClient.signIn.magicLink({
				email: value.email,
				callbackURL,
			});
			if (result?.error) {
				toast.error(result.error.message ?? "Failed to send magic link.");
			} else {
				onSuccess();
			}
		},
		validators: {
			onSubmit: z.object({
				email: z.string().email("Please enter a valid email"),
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
						{state.isSubmitting ? "Sending..." : "Send magic link"}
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

function MailIcon({ className }: { className?: string }) {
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
			<title>Email</title>
			<rect height="16" rx="2" width="20" x="2" y="4" />
			<path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
		</svg>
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
