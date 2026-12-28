import { api } from "@convex/_generated/api";
import { cn } from "@gloss/dashboard";
import { useForm } from "@tanstack/react-form";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import z from "zod";

import Loader from "@/components/loader";
import { LEAD, LoadingRows, Page, TITLE } from "@/components/page";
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
	const [isClaiming, setIsClaiming] = useState(false);

	const profile = useQuery(api.users.getMe);
	const setUsernameMutation = useMutation(api.users.setUsername);

	// Not while claiming: the answer is live, so a name that has just become
	// theirs would show as taken until the next page opens.
	const availability = useQuery(
		api.users.checkUsername,
		debouncedUsername.length >= 3 && !isClaiming
			? { username: debouncedUsername }
			: "skip"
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
			setIsClaiming(true);
			try {
				await setUsernameMutation({ username: value.username.toLowerCase() });
			} catch (err) {
				setIsClaiming(false);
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
			<Page>
				<LoadingRows rows={2} />
			</Page>
		);
	}

	// The result describes the debounced name, so it only counts once typing
	// has settled on that same name.
	const isSettled = checkingUsername === debouncedUsername;
	const isLongEnough = checkingUsername.length >= 3;
	const isAvailable = isSettled && availability?.available;
	const checkingAvailability =
		isLongEnough && !isClaiming && (!isSettled || availability === undefined);
	const showAvailability = isLongEnough && !isClaiming && !checkingAvailability;

	return (
		<Page className="max-w-[440px]">
			<h1 className={TITLE}>Choose your username</h1>
			<p className={`mt-3 wrap-anywhere ${LEAD}`}>
				Friends will find you at gloss.space/u/
				<span className="text-ink">{checkingUsername || "username"}</span>
			</p>

			<form
				className="mt-7 space-y-5"
				onSubmit={(e) => {
					e.preventDefault();
					e.stopPropagation();
					form.handleSubmit();
				}}
			>
				<form.Field name="username">
					{(field) => (
						<div className="space-y-2">
							<Label className="g-label" htmlFor={field.name}>
								Username
							</Label>
							<div className="relative">
								<Input
									autoComplete="username"
									autoCapitalize="none"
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
										"text-meta",
										isAvailable ? "text-act" : "text-bad"
									)}
								>
									{isAvailable
										? "Available"
										: (availability?.reason ?? "That one isn't available")}
								</p>
							)}

							{field.state.meta.errors[0]?.message && (
								<p className="text-meta text-bad" role="alert">
									{field.state.meta.errors[0].message}
								</p>
							)}
						</div>
					)}
				</form.Field>

				<form.Subscribe>
					{(state) => (
						<Button
							size="lg"
							disabled={
								!state.canSubmit ||
								state.isSubmitting ||
								isClaiming ||
								!isAvailable
							}
							type="submit"
						>
							{isClaiming ? "Claiming" : "Claim username"}
						</Button>
					)}
				</form.Subscribe>
			</form>
		</Page>
	);
}
