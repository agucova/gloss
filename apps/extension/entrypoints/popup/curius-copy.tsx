import { Match, Switch, createSignal } from "solid-js";

import type { Bookmark } from "../../utils/messages";
import type { createBookmark } from "./bookmark";

import { audiences } from "../../content-ui/audience";
import { isErrorResponse, sendMessage } from "../../utils/messages";
import { Button } from "./ui";

interface CuriusCopyProps {
	bookmark: ReturnType<typeof createBookmark>;
	/** Whether the note about a first save to Curius is still to be shown. */
	isFirst: boolean;
	onTurnedOff: () => void;
}

function audienceLabel(visibility: Bookmark["visibility"] | undefined): string {
	const label = audiences(null).find(({ id }) => id === visibility)?.label;
	return label ? `${label} in Gloss. ` : "";
}

/** What a saved page has to do with Curius, and a way to stop it in time. */
export function CuriusCopy(props: CuriusCopyProps) {
	const [failed, setFailed] = createSignal(false);

	async function turnOff() {
		setFailed(false);
		// The page first: it is the part that can't be undone later.
		await props.bookmark.keepInGloss();
		const response = await sendMessage({
			type: "CURIUS_SET_SEND_NEW_SAVES",
			on: false,
		});
		if (isErrorResponse(response)) setFailed(true);
		else props.onTurnedOff();
	}

	return (
		<output class="mt-3 block text-xs text-muted-foreground empty:hidden">
			<Switch>
				<Match when={failed()}>
					Couldn't turn off saving to Curius.{" "}
					<Button class="text-xs underline" onClick={turnOff} variant="quiet">
						Try again
					</Button>
				</Match>
				<Match when={props.isFirst && props.bookmark.toCurius()}>
					Saved. It's going to your Curius too, where anyone can see it. Gloss
					can't remove pages from there.{" "}
					<Button class="text-xs underline" onClick={turnOff} variant="quiet">
						Turn off
					</Button>
				</Match>
				<Match when={props.bookmark.curius() === "waiting"}>
					Waiting to go to Curius.{" "}
					<Button
						class="text-xs underline"
						disabled={props.bookmark.pending()}
						onClick={props.bookmark.keepInGloss}
						variant="quiet"
					>
						Keep it in Gloss
					</Button>
				</Match>
				<Match
					when={
						props.bookmark.curius() === "sent" && !props.bookmark.toCurius()
					}
				>
					{/* "Only me" alone would suggest it is private everywhere. */}
					{audienceLabel(props.bookmark.visibility())}Still on Curius.{" "}
					<a
						class="underline underline-offset-2"
						href="https://curius.app"
						rel="noopener noreferrer"
						target="_blank"
					>
						Open Curius
					</a>
				</Match>
				<Match when={props.bookmark.curius() === "sent"}>Also on Curius</Match>
			</Switch>
		</output>
	);
}
