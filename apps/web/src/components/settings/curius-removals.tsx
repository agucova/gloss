import { api } from "@convex/_generated/api";
import { CatchBoundary } from "@tanstack/react-router";
import { useQuery } from "convex/react";

interface RemovalWarningProps {
	/** Removals that haven't reached Curius yet, so the items are still public. */
	removing: number;
	action: "disconnect" | "delete your account";
}

/** For the description of any dialog that ends Gloss's access to Curius. */
export function RemovalWarning({ removing, action }: RemovalWarningProps) {
	if (removing === 0) return null;
	return (
		<span className="mt-3 block text-foreground">
			{removing === 1
				? `1 thing you removed is still public on Curius. If you ${action}, Gloss can't remove it. You can delete it there.`
				: `${removing.toLocaleString()} things you removed are still public on Curius. If you ${action}, Gloss can't remove them. You can delete them there.`}
		</span>
	);
}

/** Trouble with Curius must never stop someone from deleting their account. */
export function AccountRemovalWarning() {
	return (
		<CatchBoundary errorComponent={() => null} getResetKey={() => "removals"}>
			<AccountRemovals />
		</CatchBoundary>
	);
}

function AccountRemovals() {
	const status = useQuery(api.curius.getConnectionStatus);
	return (
		<RemovalWarning
			action="delete your account"
			removing={status?.connected ? status.sync.removing : 0}
		/>
	);
}
