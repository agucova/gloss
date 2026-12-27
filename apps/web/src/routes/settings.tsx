import type { ReactNode } from "react";

import { api } from "@convex/_generated/api";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";

import Loader from "@/components/loader";
import { AccountSettings } from "@/components/settings/account";
import { CuriusSettings } from "@/components/settings/curius";
import { ChangeSavedPages } from "@/components/settings/saved-pages";
import { SecuritySettings } from "@/components/settings/security";
import { errorMessage } from "@/lib/errors";
import { requireSession } from "@/lib/require-session";

export const Route = createFileRoute("/settings")({
	component: SettingsPage,
	beforeLoad: requireSession,
	head: () => ({ meta: [{ title: "Settings · Gloss" }] }),
});

const VISIBILITY_OPTIONS = [
	{ value: "public", label: "Anyone" },
	{ value: "friends", label: "Friends only" },
	{ value: "private", label: "Only me" },
] as const;

const DISPLAY_FILTER_OPTIONS = [
	{ value: "anyone", label: "Everyone" },
	{ value: "friends", label: "Friends and me" },
	{ value: "me", label: "Only me" },
] as const;

const COMMENT_OPTIONS = [
	{ value: "collapsed", label: "Collapsed" },
	{ value: "expanded", label: "Expanded" },
] as const;

function SettingsPage() {
	const settings = useQuery(api.users.getSettings);
	const updateSettings = useMutation(
		api.users.updateSettings
	).withOptimisticUpdate((store, changes) => {
		const current = store.getQuery(api.users.getSettings, {});
		if (current) {
			store.setQuery(api.users.getSettings, {}, { ...current, ...changes });
		}
	});

	async function save(changes: Parameters<typeof updateSettings>[0]) {
		try {
			await updateSettings(changes);
			toast.success("Saved", { id: "settings-saved" });
		} catch (error) {
			toast.error(errorMessage(error, "Couldn't save that change."));
		}
	}

	if (!settings) {
		return (
			<div className="flex min-h-[60vh] items-center justify-center">
				<Loader />
			</div>
		);
	}

	return (
		<div className="mx-auto w-full max-w-page px-4 py-8 sm:px-6">
			<div className="max-w-2xl space-y-12">
				<h1 className="text-xl font-medium text-foreground">Settings</h1>

				<AccountSettings />

				<section aria-labelledby="privacy-heading">
					<h2
						className="mb-4 text-base font-medium text-foreground"
						id="privacy-heading"
					>
						Privacy
					</h2>
					<div className="space-y-5">
						<SettingSelect
							description="Who can view your profile page"
							id="profileVisibility"
							onChange={(profileVisibility) => save({ profileVisibility })}
							options={VISIBILITY_OPTIONS}
							title="Profile"
							value={settings.profileVisibility}
						/>
						<SettingSelect
							description="Who can see new highlights you make"
							id="highlightsVisibility"
							onChange={(highlightsVisibility) =>
								save({ highlightsVisibility })
							}
							options={VISIBILITY_OPTIONS}
							title="Highlights"
							value={settings.highlightsVisibility}
						/>
						<div className="space-y-1">
							<SettingSelect
								description="Applies to pages you save from now on."
								id="bookmarksVisibility"
								onChange={(bookmarksVisibility) =>
									save({ bookmarksVisibility })
								}
								options={VISIBILITY_OPTIONS}
								title="Who can see pages you save"
								value={settings.bookmarksVisibility}
							/>
							<ChangeSavedPages />
						</div>
					</div>
				</section>

				<section aria-labelledby="reading-heading">
					<h2
						className="mb-4 text-base font-medium text-foreground"
						id="reading-heading"
					>
						Reading
					</h2>
					<div className="space-y-5">
						<SettingSelect
							description="Whose highlights appear on the pages you visit"
							id="highlightDisplayFilter"
							onChange={(highlightDisplayFilter) =>
								save({ highlightDisplayFilter })
							}
							options={DISPLAY_FILTER_OPTIONS}
							title="Show highlights from"
							value={settings.highlightDisplayFilter}
						/>
						<SettingSelect
							description="How comment threads first appear"
							id="commentDisplayMode"
							onChange={(commentDisplayMode) => save({ commentDisplayMode })}
							options={COMMENT_OPTIONS}
							title="Comments"
							value={settings.commentDisplayMode}
						/>
					</div>
				</section>

				<CuriusSettings />

				<SecuritySettings />
			</div>
		</div>
	);
}

interface SettingSelectProps<T extends string> {
	id: string;
	title: string;
	description: ReactNode;
	value: T;
	options: ReadonlyArray<{ value: T; label: string }>;
	onChange: (value: T) => void;
}

function SettingSelect<T extends string>({
	id,
	title,
	description,
	value,
	options,
	onChange,
}: SettingSelectProps<T>) {
	return (
		<div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-8">
			<div>
				<label className="text-sm text-foreground" htmlFor={id}>
					{title}
				</label>
				<p className="text-xs text-muted-foreground" id={`${id}-description`}>
					{description}
				</p>
			</div>
			<select
				aria-describedby={`${id}-description`}
				className="h-9 w-full rounded-lg border border-input bg-background px-3 text-base text-foreground transition-colors outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 sm:w-48 sm:shrink-0 md:text-sm"
				id={id}
				onChange={(event) => {
					const next = options.find((o) => o.value === event.target.value);
					if (next) onChange(next.value);
				}}
				value={value}
			>
				{options.map((option) => (
					<option key={option.value} value={option.value}>
						{option.label}
					</option>
				))}
			</select>
		</div>
	);
}
