import type { Id } from "@convex/_generated/dataModel";

import { api } from "@convex/_generated/api";
import { useMutation } from "convex/react";
import { Check, ChevronDown, MoreHorizontal } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { errorMessage } from "@/lib/errors";

export type Relationship =
	| "self"
	| "friends"
	| "incoming"
	| "outgoing"
	| "none";

interface RelationshipActionsProps {
	userId: Id<"users">;
	name: string;
	relationship: Relationship;
	friendshipId: Id<"friendships"> | null | undefined;
	/** Where this is the main thing to do. Quieter in lists. */
	isMain?: boolean;
	/** Shows a friend's actions behind "More", for lists of friends. */
	isCompact?: boolean;
	/** Runs after a request is sent or accepted. */
	onConnected?: () => void;
}

/**
 * The actions available between the viewer and one other person. Queries are
 * live, so a successful mutation re-renders this with the next relationship
 * and there is no local copy of the state to keep in step.
 */
export function RelationshipActions({
	userId,
	name,
	relationship,
	friendshipId,
	isMain = false,
	isCompact = false,
	onConnected,
}: RelationshipActionsProps) {
	const sendRequest = useMutation(api.friendships.sendRequest);
	const cancelRequest = useMutation(api.friendships.cancelRequest);
	const accept = useMutation(api.friendships.accept);
	const reject = useMutation(api.friendships.reject);
	const removeFriend = useMutation(api.friendships.removeFriend);
	const [busy, setBusy] = useState(false);
	const [confirmingRemoval, setConfirmingRemoval] = useState(false);

	async function connect(action: () => Promise<unknown>, fallback: string) {
		if (await run(action, fallback)) onConnected?.();
	}

	async function run(action: () => Promise<unknown>, fallback: string) {
		setBusy(true);
		try {
			await action();
			return true;
		} catch (error) {
			toast.error(errorMessage(error, fallback));
			return false;
		} finally {
			setBusy(false);
		}
	}

	const size = isMain ? "lg" : "sm";
	const variant = isMain ? "default" : "outline";

	if (relationship === "friends") {
		return (
			<>
				<DropdownMenu>
					<DropdownMenuTrigger
						aria-label={isCompact ? `More about ${name}` : `Friends: ${name}`}
						render={
							isCompact ? (
								<button
									aria-label={`More about ${name}`}
									className="g-icon-button"
									disabled={busy}
									type="button"
								/>
							) : (
								<Button disabled={busy} size={size} variant="outline" />
							)
						}
					>
						{isCompact ? (
							<MoreHorizontal className="size-4" />
						) : (
							<>
								<Check />
								Friends
								<ChevronDown className="text-soft" />
							</>
						)}
					</DropdownMenuTrigger>
					<DropdownMenuContent align="end">
						<DropdownMenuItem
							onClick={() => setConfirmingRemoval(true)}
							variant="destructive"
						>
							Remove friend
						</DropdownMenuItem>
					</DropdownMenuContent>
				</DropdownMenu>
				<ConfirmDialog
					confirmLabel="Remove friend"
					description={`You and ${name} will stop seeing each other's friends-only highlights. They won't be told.`}
					onConfirm={() =>
						run(
							() => removeFriend({ targetUserId: userId }),
							"Couldn't remove this friend."
						)
					}
					onOpenChange={setConfirmingRemoval}
					open={confirmingRemoval}
					title={`Remove ${name}?`}
				/>
			</>
		);
	}

	if (relationship === "incoming" && friendshipId) {
		return (
			<div className="flex gap-2">
				<Button
					aria-label={`Accept: ${name}`}
					disabled={busy}
					onClick={() =>
						connect(
							() => accept({ id: friendshipId }),
							"Couldn't accept this request."
						)
					}
					size={size}
					variant={variant}
				>
					Accept
				</Button>
				<Button
					aria-label={`Decline: ${name}`}
					disabled={busy}
					onClick={() =>
						run(
							() => reject({ id: friendshipId }),
							"Couldn't decline this request."
						)
					}
					size={size}
					variant={isMain ? "outline" : "ghost"}
				>
					Decline
				</Button>
			</div>
		);
	}

	if (relationship === "outgoing" && friendshipId) {
		return (
			<Button
				aria-label={`Cancel request: ${name}`}
				disabled={busy}
				onClick={() =>
					run(
						() => cancelRequest({ id: friendshipId }),
						"Couldn't cancel this request."
					)
				}
				size={size}
				variant="outline"
			>
				Cancel request
			</Button>
		);
	}

	if (relationship === "none") {
		return (
			<Button
				aria-label={`Add friend: ${name}`}
				disabled={busy}
				onClick={() =>
					connect(
						() => sendRequest({ addresseeId: userId }),
						"Couldn't send this request."
					)
				}
				size={size}
				variant={variant}
			>
				Add friend
			</Button>
		);
	}

	return null;
}
