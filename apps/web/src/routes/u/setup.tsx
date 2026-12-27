import { api } from "@convex/_generated/api";
import { cn } from "@gloss/dashboard";
import { useForm } from "@tanstack/react-form";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import z from "zod";

import Loader from "@/components/loader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { errorMessage } from "@/lib/errors";
import { nextOnboardingStep } from "@/lib/onboarding";
import { requireSession } from "@/lib/require-session";
import { sanitizeReturnTo } from "@/lib/return-to";

const USERNAME_PATTERN = /^[a-zA-Z0-9_]+$/;

export const Route = createFileRoute("/u/setup")({
	component: UsernameSetupPage,
	validateSearch: (search: Record<string, unknown>): { returnTo?: string } => ({
		returnTo: typeof search.returnTo === "string" ? search.returnTo : undefined,
	}),
	beforeLoad: requireSession,
	head: () => ({ meta: [{ title: "Choose a username · Gloss" }] }),
});

function UsernameSetupPage() {
	const navigate = useNavigate();
	const returnTo = sanitizeReturnTo(
		Route.useSearch().returnTo,
		window.location.origin
	);
	const [checkingUsername, setCheckingUsername] = useState("");
	const [debouncedUsername, setDebouncedUsername] = useState("");

	const profile = useQuery(api.users.getMe);
	const setUsernameMutation = useMutation(api.users.setUsername);

	// Check username availability
	const availability = useQuery(
		api.users.checkUsername,
		debouncedUsername.length >= 3 ? { username: debouncedUsername } : "skip"
	);

	// Covers both arriving here with a username and having just claimed one.
	useEffect(() => {
		if (!profile?.username) return;
		if (returnTo) {
			window.location.replace(returnTo);
			return;
		}
		void navigate({ to: nextOnboardingStep(profile), replace: true });
	}, [profile, navigate, returnTo]);

	// Debounce username check
	useEffect(() => {
		const timer = setTimeout(() => {
			setDebouncedUsername(checkingUsername);
		}, 300);
		return () => clearTimeout(timer);
	}, [checkingUsername]);

	const form = useForm({
		defaultValues: {
			username: "",
		},
		onSubmit: async ({ value }) => {
			try {
				await setUsernameMutation({ username: value.username.toLowerCase() });
			} catch (err) {
				toast.error(errorMessage(err, "Couldn't claim that username."));
			}
		},
		validators: {
			onSubmit: z.object({
				username: z
					.string()
					.min(3, "Username must be at least 3 characters")
					.max(20, "Username must be at most 20 characters")
					.regex(
						USERNAME_PATTERN,
						"Username can only contain letters, numbers, and underscores"
					),
			}),
		},
	});

	if (profile === undefined) {
		return (
			<div className="flex min-h-[calc(100vh-4rem)] items-center justify-center">
				<Loader />
			</div>
		);
	}

	// The result describes the debounced name, so it only counts once typing
	// has settled on that same name.
	const isSettled = checkingUsername === debouncedUsername;
	const isLongEnough = checkingUsername.length >= 3;
	const isAvailable = isSettled && availability?.available;
	const checkingAvailability =
		isLongEnough && (!isSettled || availability === undefined);
	const showAvailability = isLongEnough && !checkingAvailability;

	return (
		<div className="flex min-h-[calc(100vh-4rem)] flex-col items-center justify-center px-6 py-16">
			<div className="relative w-full max-w-sm">
				<div className="mb-10 text-center">
					<h1 className="text-lg font-medium tracking-tight text-foreground">
						Choose your username
					</h1>
					<p className="mt-2 text-sm leading-relaxed text-muted-foreground">
						Friends will find you at gloss.space/u/
						<span className="font-medium text-foreground">
							{checkingUsername || "username"}
						</span>
					</p>
				</div>

				<form
					className="space-y-5"
					onSubmit={(e) => {
						e.preventDefault();
						e.stopPropagation();
						form.handleSubmit();
					}}
				>
					<form.Field name="username">
						{(field) => (
							<div className="space-y-2">
								<Label
									className="text-xs font-normal text-muted-foreground"
									htmlFor={field.name}
								>
									Username
								</Label>
								<div className="relative">
									<Input
										autoComplete="username"
										className="h-10 rounded-lg text-sm"
										id={field.name}
										name={field.name}
										onBlur={field.handleBlur}
										onChange={(e) => {
											field.handleChange(e.target.value);
											setCheckingUsername(e.target.value);
										}}
										placeholder="your_username"
										value={field.state.value}
									/>
									{checkingAvailability && (
										<div className="absolute top-1/2 right-3 -translate-y-1/2">
											<Loader className="h-4 w-4" inline />
										</div>
									)}
								</div>

								{showAvailability && (
									<p
										className={cn(
											"text-xs",
											isAvailable
												? "text-green-700 dark:text-green-500"
												: "text-destructive"
										)}
									>
										{isAvailable
											? "Available"
											: (availability?.reason ?? "That one isn't available")}
									</p>
								)}

								{field.state.meta.errors[0]?.message && (
									<p className="text-xs text-destructive" role="alert">
										{field.state.meta.errors[0].message}
									</p>
								)}
							</div>
						)}
					</form.Field>

					<form.Subscribe>
						{(state) => (
							<Button
								className="mt-2 h-10 w-full rounded-lg text-sm"
								disabled={
									!state.canSubmit || state.isSubmitting || !isAvailable
								}
								type="submit"
							>
								{state.isSubmitting ? "Claiming" : "Claim username"}
							</Button>
						)}
					</form.Subscribe>
				</form>
			</div>
		</div>
	);
}
