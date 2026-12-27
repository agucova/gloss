import { api } from "@convex/_generated/api";
import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useQuery } from "convex/react";

import { requireSession } from "@/lib/require-session";

export const Route = createFileRoute("/profile")({
	component: ProfileRedirect,
	beforeLoad: requireSession,
});

function ProfileRedirect() {
	const me = useQuery(api.users.getMe);

	if (me === undefined) return null; // Loading

	if (!me) return <Navigate to="/login" />;

	if (me.username) {
		return <Navigate params={{ username: me.username }} to="/u/$username" />;
	}

	return <Navigate to="/u/setup" />;
}
