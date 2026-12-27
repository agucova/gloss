import { api } from "@convex/_generated/api";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useConvexAuth, useQuery } from "convex/react";
import { useState } from "react";

import {
	LEAD,
	LoadingRows,
	OfflineNotice,
	Page,
	TEXT_LINK,
	TITLE,
} from "@/components/page";
import { ProfileEditModal } from "@/components/profile/profile-edit-modal";
import { ProfileHeader } from "@/components/profile/profile-header";
import { ProfileTabs } from "@/components/profile/profile-tabs";

export const Route = createFileRoute("/u/$username")({
	component: ProfilePage,
	head: ({ params }) => ({
		meta: [{ title: `@${params.username} · Gloss` }],
	}),
});

function ProfilePage() {
	const { username } = Route.useParams();
	const { isLoading, isAuthenticated } = useConvexAuth();
	// Asking before the session resolves would answer as a signed-out visitor
	// and briefly call a friend's profile unavailable.
	const profile = useQuery(
		api.users.getByUsername,
		isLoading ? "skip" : { username }
	);
	const [editing, setEditing] = useState(false);

	if (profile === undefined) {
		return (
			<Page>
				<OfflineNotice />
				<LoadingRows />
			</Page>
		);
	}

	if (!profile) {
		return (
			<Page>
				<h1 className={TITLE}>@{username} isn't available</h1>
				{/* Private and missing look alike on purpose, so a private account
				    can't be confirmed by visiting its address. */}
				<p className={`mt-3 max-w-[46ch] ${LEAD}`}>
					There may be no one with this username, or their profile may be
					private.
				</p>
				{isAuthenticated ? (
					<Link className={`mt-6 inline-block ${TEXT_LINK}`} to="/friends">
						Find people
					</Link>
				) : (
					<Link
						className={`mt-6 inline-block ${TEXT_LINK}`}
						search={{ returnTo: `/u/${username}` }}
						to="/login"
					>
						Sign in to Gloss
					</Link>
				)}
			</Page>
		);
	}

	return (
		<Page>
			<OfflineNotice />
			<ProfileHeader
				isSignedIn={isAuthenticated}
				onEdit={() => setEditing(true)}
				profile={profile}
			/>
			<ProfileTabs
				isSignedIn={isAuthenticated}
				key={profile._id}
				profile={profile}
			/>
			{profile.isOwnProfile && editing && (
				<ProfileEditModal onClose={() => setEditing(false)} profile={profile} />
			)}
		</Page>
	);
}
