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
								className="g-field min-h-24 text-base md:text-body"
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
							<p className="mt-1 flex justify-between text-meta text-soft">
								<span>You can use Markdown for links and emphasis.</span>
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
								<span className="flex h-10 items-center rounded-l-md border border-r-0 border-field bg-wash px-3 text-body text-soft">
									@
								</span>
								<Input
									className="flex-1 rounded-l-none"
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
								<span className="flex h-10 items-center rounded-l-md border border-r-0 border-field bg-wash px-3 text-body text-soft">
									@
								</span>
								<Input
									className="flex-1 rounded-l-none"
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

				<div className="flex justify-end gap-2 pt-3">
					<Button onClick={onClose} type="button" variant="ghost">
						Cancel
					</Button>
					<form.Subscribe>
						{(state) => (
							<Button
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
			<Label className="g-label" htmlFor={id}>
				{label}
			</Label>
			{children}
			<p
				className="text-meta text-bad empty:hidden"
				id={`${id}-error`}
				role="alert"
			>
				{error}
			</p>
		</div>
	);
}
