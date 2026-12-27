import { api } from "@convex/_generated/api";
import { audiencesFor } from "@gloss/dashboard/utils/audience";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";

import { GreyLine, LoadingLines } from "@/components/library/list-parts";
import { AccountSettings } from "@/components/settings/account";
import { CuriusSettings } from "@/components/settings/curius";
import { SettingSelect, SettingsSection } from "@/components/settings/layout";
import { ChangeSavedPages } from "@/components/settings/saved-pages";
import { SecuritySettings } from "@/components/settings/security";
import { type ThemeChoice, useSyncedTheme } from "@/components/theme-provider";
import { errorMessage } from "@/lib/errors";
import { requireSession } from "@/lib/require-session";

export const Route = createFileRoute("/settings")({
	component: SettingsPage,
	beforeLoad: requireSession,
	head: () => ({ meta: [{ title: "Settings · Gloss" }] }),
});

/** Defaults never include Curius, which has its own switch below. */
const AUDIENCE_OPTIONS = audiencesFor(false).map(({ visibility, label }) => ({
	value: visibility,
	label,
}));

const DISPLAY_FILTER_OPTIONS = [
	{ value: "me", label: "Only me" },
	{ value: "friends", label: "Friends and me" },
	{ value: "anyone", label: "Everyone" },
] as const;

const COMMENT_OPTIONS = [
	{ value: "collapsed", label: "Collapsed" },
	{ value: "expanded", label: "Expanded" },
] as const;

const THEME_OPTIONS: ReadonlyArray<{ value: ThemeChoice; label: string }> = [
	{ value: "system", label: "Same as your device" },
	{ value: "light", label: "Light" },
	{ value: "dark", label: "Dark" },
];

function SettingsPage() {
	const { theme, setTheme } = useSyncedTheme();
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
			toast("Saved", { id: "settings-saved" });
		} catch (error) {
			toast.error(errorMessage(error, "Couldn't save that change."));
		}
	}

	return (
		<main className="mx-auto w-full max-w-[860px] px-5 pt-8.5 pb-13 min-[760px]:px-7">
			<h1 className="mb-8.5 text-[2rem] leading-[1.14]">Settings</h1>
			{settings ? (
				<>
					<SettingsSection id="audience" title="Who can see what you save">
						<div className="space-y-1.5">
							<SettingSelect
								description="Applies to pages you save from now on."
								id="bookmarksVisibility"
								onChange={(bookmarksVisibility) =>
									save({ bookmarksVisibility })
								}
								options={AUDIENCE_OPTIONS}
								title="Who can see pages you save"
								value={settings.bookmarksVisibility}
							/>
							<ChangeSavedPages />
						</div>
						<SettingSelect
							description="Applies to highlights you make from now on."
							id="highlightsVisibility"
							onChange={(highlightsVisibility) =>
								save({ highlightsVisibility })
							}
							options={AUDIENCE_OPTIONS}
							title="Highlights"
							value={settings.highlightsVisibility}
						/>
						<SettingSelect
							description="Who can open your profile page."
							id="profileVisibility"
							onChange={(profileVisibility) => save({ profileVisibility })}
							options={AUDIENCE_OPTIONS}
							title="Profile"
							value={settings.profileVisibility}
						/>
					</SettingsSection>

					<CuriusSettings />

					<SettingsSection id="appearance" title="Appearance">
						<SettingSelect
							description="Light or dark, here and in the extension."
							id="theme"
							onChange={(choice) => void setTheme(choice)}
							options={THEME_OPTIONS}
							title="Theme"
							value={theme}
						/>
						<SettingSelect
							description="Whose highlights appear on the pages you visit."
							id="highlightDisplayFilter"
							onChange={(highlightDisplayFilter) =>
								save({ highlightDisplayFilter })
							}
							options={DISPLAY_FILTER_OPTIONS}
							title="Show highlights from"
							value={settings.highlightDisplayFilter}
						/>
						<SettingSelect
							description="How comments first appear on a page."
							id="commentDisplayMode"
							onChange={(commentDisplayMode) => save({ commentDisplayMode })}
							options={COMMENT_OPTIONS}
							title="Comments"
							value={settings.commentDisplayMode}
						/>
					</SettingsSection>

					<AccountSettings />
					<SecuritySettings />
				</>
			) : (
				<SettingsSkeleton />
			)}
		</main>
	);
}

function SettingsSkeleton() {
	return (
		<LoadingLines label="Loading your settings">
			{[1, 2, 3, 4].map((section) => (
				<div
					className="grid gap-x-13 gap-y-4 border-t border-rule py-8.5 min-[920px]:grid-cols-[176px_minmax(0,1fr)]"
					key={section}
				>
					<GreyLine className="w-28" />
					<div className="space-y-3">
						<GreyLine className="w-2/5" />
						<GreyLine className="w-3/5" />
					</div>
				</div>
			))}
		</LoadingLines>
	);
}
