import type { FunctionReturnType } from "convex/server";

import { api } from "@convex/_generated/api";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { errorMessage } from "@/lib/errors";

type Counts = NonNullable<
	FunctionReturnType<typeof api.bookmarks.audienceCounts>
>;
type Audience = "public" | "friends" | "private";

/** From widest to narrowest. */
const AUDIENCES: readonly Audience[] = ["public", "friends", "private"];

const LABELS: Record<Audience, string> = {
	public: "Anyone",
	friends: "Friends only",
	private: "Only me",
};
const SEEN_BY: Record<Audience, string> = {
	public: "by anyone",
	friends: "by your Gloss friends",
	private: "only by you",
};

interface Change {
	to: Audience;
	/** Only the groups the confirmation names, so no other can be revealed. */
	groups: { audience: Audience; pages: number }[];
	total: number;
	/** Whether a page being hidden from someone has a copy on Curius. */
	copies: "known" | "possible" | "none";
}

function planChange(counts: Counts, to: Audience): Change {
	const groups = AUDIENCES.filter(
		(audience) => audience !== to && counts[audience].pages > 0
	).map((audience) => ({ audience, pages: counts[audience].pages }));
	const narrowed = groups.filter(
		({ audience }) => AUDIENCES.indexOf(audience) < AUDIENCES.indexOf(to)
	);
	let copies: Change["copies"] = "none";
	if (narrowed.some(({ audience }) => counts[audience].onCurius > 0)) {
		copies = "known";
	} else if (narrowed.length > 0 && counts.mayHaveCopies) {
		// Pages imported by earlier versions don't say whether they have one.
		copies = "possible";
	}
	return {
		to,
		groups,
		total: groups.reduce((sum, { pages }) => sum + pages, 0),
		copies,
	};
}

const COPIES_LINE: Record<Change["copies"], string> = {
	known: " Copies already on Curius stay there. You can delete them on Curius.",
	possible:
		" Copies on Curius, if any, stay there. You can delete them on Curius.",
	none: "",
};

/**
 * Changes the audience of pages already saved. The setting above it is only a
 * default for new ones, so nothing older changes without going through here.
 */
export function ChangeSavedPages() {
	const counts = useQuery(api.bookmarks.audienceCounts);
	const changeAudience = useMutation(api.bookmarks.changeAudience);
	const [step, setStep] = useState<"choose" | "confirm">();
	// Kept as it was shown, so the text holds still while the dialog closes.
	const [change, setChange] = useState<Change>();

	if (!counts || AUDIENCES.every((audience) => counts[audience].pages === 0)) {
		return null;
	}

	return (
		<>
			<Button
				className="-ml-2.5 data-disabled:opacity-50"
				disabled={counts.changing}
				// Focus comes back here from the dialog just as the change begins.
				focusableWhenDisabled
				onClick={() => setStep("choose")}
				size="sm"
				variant="ghost"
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
				<ul className="space-y-2">
					{AUDIENCES.map((to) => {
						const plan = planChange(counts, to);
						return (
							<li key={to}>
								<Button
									className="h-auto w-full justify-between py-3"
									disabled={plan.total === 0}
									onClick={() => {
										setChange(plan);
										setStep("confirm");
									}}
									variant="outline"
								>
									{LABELS[to]}
									<span className="text-xs font-normal text-muted-foreground">
										{plan.total === 0
											? "No pages to change"
											: `Changes ${pageCount(plan.total)}`}
									</span>
								</Button>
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

function describeChange({ to, groups, total, copies }: Change) {
	const saved = `${total.toLocaleString()} saved ${total === 1 ? "page" : "pages"}`;
	const now =
		groups.length === 1
			? `${total === 1 ? "It's" : "They're"} now seen ${groups.map(({ audience }) => SEEN_BY[audience]).join()}.`
			: `${groups
					.map(({ audience, pages }, index) =>
						index === 0
							? `${pages.toLocaleString()} ${pages === 1 ? "is" : "are"} now seen ${SEEN_BY[audience]}`
							: `${pages.toLocaleString()} ${SEEN_BY[audience]}`
					)
					.join(", and ")}.`;
	const description = now + COPIES_LINE[copies];

	switch (to) {
		case "public":
			return {
				title: `Show ${saved} to everyone?`,
				description,
				confirmLabel: `Show ${pageCount(total)}`,
			};
		case "friends":
			// Can reveal some pages and hide others, so it names the result.
			return {
				title: `Let only your Gloss friends see ${saved}?`,
				description,
				confirmLabel: `Change ${pageCount(total)}`,
			};
		case "private":
			return {
				title: `Make ${saved} visible only to you?`,
				description,
				confirmLabel: `Hide ${pageCount(total)}`,
			};
	}
}

function pageCount(pages: number) {
	return `${pages.toLocaleString()} ${pages === 1 ? "page" : "pages"}`;
}
