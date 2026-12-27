import type { Id } from "@convex/_generated/dataModel";

import { api } from "@convex/_generated/api";
import { useForm } from "@tanstack/react-form";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import z from "zod";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { errorMessage } from "@/lib/errors";

const TWITTER_HANDLE_PATTERN = /^[a-zA-Z0-9_]{0,15}$/;
const GITHUB_HANDLE_PATTERN = /^[a-zA-Z0-9-]{0,39}$/;

interface ProfileEditModalProps {
	profile: {
		_id: Id<"users">;
		name: string;
		username?: string | null;
		bio?: string | null;
		website?: string | null;
		twitterHandle?: string | null;
		githubHandle?: string | null;
	};
	onClose: () => void;
}

export function ProfileEditModal({ profile, onClose }: ProfileEditModalProps) {
	const updateProfileMutation = useMutation(api.users.updateProfile);

	const form = useForm({
		defaultValues: {
			name: profile.name,
			bio: profile.bio ?? "",
			website: profile.website ?? "",
			twitterHandle: profile.twitterHandle ?? "",
			githubHandle: profile.githubHandle ?? "",
		},
		onSubmit: async ({ value }) => {
			try {
				await updateProfileMutation({
					// Empty strings are sent as they are: they clear the field.
					name: value.name.trim(),
					bio: value.bio.trim(),
					website: value.website.trim(),
					twitterHandle: value.twitterHandle,
					githubHandle: value.githubHandle,
				});
				toast.success("Profile updated");
				onClose();
			} catch (error) {
				toast.error(errorMessage(error, "Couldn't update your profile."));
			}
		},
		validators: {
			onSubmit: z.object({
				name: z.string().trim().min(1, "Name is required").max(100),
				bio: z.string().max(280, "Bio must be 280 characters or less"),
				website: z.union([z.string().url("Invalid URL"), z.literal("")]),
				twitterHandle: z.union([
					z.string().regex(TWITTER_HANDLE_PATTERN, "Invalid Twitter handle"),
					z.literal(""),
				]),
				githubHandle: z.union([
					z.string().regex(GITHUB_HANDLE_PATTERN, "Invalid GitHub username"),
					z.literal(""),
				]),
			}),
		},
	});

	return (
		<Dialog
			onOpenChange={(open) => !open && onClose()}
			open
			title="Edit profile"
		>
			<form
				className="space-y-4"
				onSubmit={(e) => {
					e.preventDefault();
					e.stopPropagation();
					form.handleSubmit();
				}}
			>
				<form.Field name="name">
					{(field) => (
						<FormField
							id={field.name}
							error={field.state.meta.errors[0]?.message}
							label="Name"
						>
							<Input
								className="h-9 rounded-lg"
								aria-describedby={`${field.name}-error`}
								aria-invalid={field.state.meta.errors.length > 0}
								id={field.name}
								name={field.name}
								onBlur={field.handleBlur}
								onChange={(e) => field.handleChange(e.target.value)}
								placeholder="Your name"
								value={field.state.value}
							/>
						</FormField>
					)}
				</form.Field>

				<form.Field name="bio">
					{(field) => (
						<FormField
							id={field.name}
							error={field.state.meta.errors[0]?.message}
							label="Bio"
						>
							<textarea
								className="flex min-h-[80px] w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 dark:bg-input/30"
								aria-describedby={`${field.name}-error`}
								aria-invalid={field.state.meta.errors.length > 0}
								id={field.name}
								maxLength={280}
								name={field.name}
								onBlur={field.handleBlur}
								onChange={(e) => field.handleChange(e.target.value)}
								placeholder="A short bio about yourself"
								value={field.state.value}
							/>
							<p className="mt-1 flex justify-between text-xs text-muted-foreground">
								<span className="flex items-center gap-1">
									<svg
										aria-hidden="true"
										className="h-3.5 w-3.5"
										fill="currentColor"
										viewBox="0 0 16 16"
									>
										<path d="M14 3a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h12zM2 2a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H2z" />
										<path d="M9.146 8.146a.5.5 0 0 1 .708 0L11.5 9.793l1.646-1.647a.5.5 0 0 1 .708.708l-2 2a.5.5 0 0 1-.708 0l-2-2a.5.5 0 0 1 0-.708z" />
										<path d="M11.5 5a.5.5 0 0 1 .5.5v4a.5.5 0 0 1-1 0v-4a.5.5 0 0 1 .5-.5z" />
										<path d="M3.56 11V5.01h1.064l1.216 3.376 1.208-3.376h1.064V11H7.12V6.78L5.872 10.16H5.208L3.96 6.78V11H3.56z" />
									</svg>
									Markdown supported
								</span>
								<span>{field.state.value.length}/280</span>
							</p>
						</FormField>
					)}
				</form.Field>

				<form.Field name="website">
					{(field) => (
						<FormField
							id={field.name}
							error={field.state.meta.errors[0]?.message}
							label="Website"
						>
							<Input
								className="h-9 rounded-lg"
								aria-describedby={`${field.name}-error`}
								aria-invalid={field.state.meta.errors.length > 0}
								id={field.name}
								name={field.name}
								onBlur={field.handleBlur}
								onChange={(e) => field.handleChange(e.target.value)}
								placeholder="https://yourwebsite.com"
								type="url"
								value={field.state.value}
							/>
						</FormField>
					)}
				</form.Field>

				<form.Field name="twitterHandle">
					{(field) => (
						<FormField
							id={field.name}
							error={field.state.meta.errors[0]?.message}
							label="X (Twitter)"
						>
							<div className="flex">
								<span className="flex h-9 items-center rounded-l-lg border border-r-0 border-input bg-muted px-3 text-sm text-muted-foreground">
									@
								</span>
								<Input
									className="h-9 flex-1 rounded-l-none rounded-r-lg"
									aria-describedby={`${field.name}-error`}
									aria-invalid={field.state.meta.errors.length > 0}
									id={field.name}
									name={field.name}
									onBlur={field.handleBlur}
									onChange={(e) => field.handleChange(e.target.value)}
									placeholder="username"
									value={field.state.value}
								/>
							</div>
						</FormField>
					)}
				</form.Field>

				<form.Field name="githubHandle">
					{(field) => (
						<FormField
							id={field.name}
							error={field.state.meta.errors[0]?.message}
							label="GitHub"
						>
							<div className="flex">
								<span className="flex h-9 items-center rounded-l-lg border border-r-0 border-input bg-muted px-3 text-sm text-muted-foreground">
									@
								</span>
								<Input
									className="h-9 flex-1 rounded-l-none rounded-r-lg"
									aria-describedby={`${field.name}-error`}
									aria-invalid={field.state.meta.errors.length > 0}
									id={field.name}
									name={field.name}
									onBlur={field.handleBlur}
									onChange={(e) => field.handleChange(e.target.value)}
									placeholder="username"
									value={field.state.value}
								/>
							</div>
						</FormField>
					)}
				</form.Field>

				<div className="flex gap-3 pt-4">
					<Button
						className="flex-1"
						onClick={onClose}
						type="button"
						variant="outline"
					>
						Cancel
					</Button>
					<form.Subscribe>
						{(state) => (
							<Button
								className="flex-1"
								disabled={!state.canSubmit || state.isSubmitting}
								type="submit"
							>
								{state.isSubmitting ? "Saving…" : "Save"}
							</Button>
						)}
					</form.Subscribe>
				</div>
			</form>
		</Dialog>
	);
}

interface FormFieldProps {
	id: string;
	label: string;
	error?: string;
	children: React.ReactNode;
}

function FormField({ id, label, error, children }: FormFieldProps) {
	return (
		<div className="space-y-1.5">
			<Label className="text-xs font-normal text-muted-foreground" htmlFor={id}>
				{label}
			</Label>
			{children}
			<p
				className="text-xs text-destructive empty:hidden"
				id={`${id}-error`}
				role="alert"
			>
				{error}
			</p>
		</div>
	);
}
