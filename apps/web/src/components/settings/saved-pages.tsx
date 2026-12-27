import { api } from "@convex/_generated/api";
import { audiencesFor } from "@gloss/dashboard/utils/audience";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import {
	type AudienceChange,
	describeChange,
	pageCount,
	planChange,
} from "@/lib/audience-change";
import { errorMessage } from "@/lib/errors";

/**
 * Changes the audience of pages already saved. The setting above it is only a
 * default for new ones, so nothing older changes without going through here.
 */
export function ChangeSavedPages() {
	const counts = useQuery(api.bookmarks.audienceCounts);
	const changeAudience = useMutation(api.bookmarks.changeAudience);
	const [step, setStep] = useState<"choose" | "confirm">();
	// Kept as it was shown, so the text holds still while the dialog closes.
	const [change, setChange] = useState<AudienceChange>();

	const saved = counts
		? counts.private.pages + counts.friends.pages + counts.public.pages
		: 0;
	if (!counts || saved === 0) return null;

	return (
		<>
			<Button
				className="h-auto min-h-6 p-0 data-disabled:opacity-50"
				disabled={counts.changing}
				// Focus comes back here from the dialog just as the change begins.
				focusableWhenDisabled
				onClick={() => setStep("choose")}
				variant="link"
			>
				{counts.changing
					? "Changing your saved pages…"
					: "Change pages you've already saved"}
			</Button>
			<Dialog
				onOpenChange={(open) => !open && setStep(undefined)}
				open={step === "choose"}
				title="Who should see them?"
			>
				<ul className="-mx-3">
					{audiencesFor(false).map(({ visibility, label }) => {
						const plan = planChange(counts, visibility);
						return (
							<li key={visibility}>
								<button
									className="g-menu-item min-h-11 justify-between px-3 text-body disabled:cursor-default disabled:bg-transparent disabled:opacity-50"
									disabled={plan.total === 0}
									onClick={() => {
										setChange(plan);
										setStep("confirm");
									}}
									type="button"
								>
									{label}
									<span className="g-details">
										{plan.total === 0
											? "No pages to change"
											: `Changes ${pageCount(plan.total)}`}
									</span>
								</button>
							</li>
						);
					})}
				</ul>
			</Dialog>
			{change && (
				<ConfirmDialog
					{...describeChange(change)}
					onConfirm={async () => {
						try {
							await changeAudience({
								from: change.groups.map(({ audience }) => audience),
								to: change.to,
							});
						} catch (error) {
							toast.error(errorMessage(error, "Couldn't change those pages."));
							return false;
						}
					}}
					onOpenChange={(open) => !open && setStep(undefined)}
					open={step === "confirm"}
				/>
			)}
		</>
	);
}
