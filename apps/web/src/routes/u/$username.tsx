import { api } from "@convex/_generated/api";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useConvexAuth, useQuery } from "convex/react";
import { useState } from "react";

import Loader from "@/components/loader";
import { ProfileEditModal } from "@/components/profile/profile-edit-modal";
import { ProfileHeader } from "@/components/profile/profile-header";
import { ProfileTabs } from "@/components/profile/profile-tabs";

export const Route = createFileRoute("/u/$username")({
	component: ProfilePage,
	head: ({ params }) => ({
		meta: [{ title: `@${params.username} · Gloss` }],
	}),
});

const LINK_CLASS = "mt-6 text-sm text-foreground underline underline-offset-4";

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
			<div className="flex min-h-[60vh] items-center justify-center">
				<Loader />
			</div>
		);
	}

	if (!profile) {
		return (
			<div className="flex min-h-[60vh] flex-col items-center justify-center px-6 text-center">
				<h1 className="text-lg font-medium break-all text-foreground">
					@{username} isn't available
				</h1>
				{/* Private and missing look alike on purpose, so a private account
				    can't be confirmed by visiting its address. */}
				<p className="mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">
					There may be no one with this username, or their profile may be
					private.
				</p>
				{isAuthenticated ? (
					<Link className={LINK_CLASS} to="/friends">
						Find people
					</Link>
				) : (
					<Link
						className={LINK_CLASS}
						search={{ returnTo: `/u/${username}` }}
						to="/login"
					>
						Sign in to Gloss
					</Link>
				)}
			</div>
		);
	}

	return (
		<div className="mx-auto grid w-full max-w-page grid-cols-1 gap-8 px-4 py-8 sm:px-6 md:grid-cols-[200px_minmax(0,1fr)] md:gap-10">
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
		</div>
	);
}
