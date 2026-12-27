import { redirect } from "@tanstack/react-router";

import { authClient } from "./auth-client";

/**
 * `beforeLoad` guard for signed-in routes. Sends visitors to log in and brings
 * them back to where they were headed.
 */
export async function requireSession({
	location,
}: {
	location: { href: string };
}) {
	const session = await authClient.getSession();
	if (!session.data) {
		throw redirect({ to: "/login", search: { returnTo: location.href } });
	}
	return { session: session.data };
}
