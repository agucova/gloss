import { Match, Show, Switch, createSignal } from "solid-js";

import type { Message, UserSettings } from "../../utils/messages";
import type { createBookmark } from "./bookmark";

import { isErrorResponse, sendMessage } from "../../utils/messages";
import { Button } from "./ui";

interface CuriusCopyProps {
	bookmark: ReturnType<typeof createBookmark>;
	settings: UserSettings | null;
	/** Whether the note about a first save to Curius is still to be shown. */
	isFirst: boolean;
	onTurnedOff: () => void;
}

interface RemoveThereProps {
	item: Extract<Message, { type: "CURIUS_REMOVE_COPY" }>["item"];
	settings: UserSettings | null;
}

/** Take a page Gloss put on Curius off it again. */
export function RemoveThere(props: RemoveThereProps) {
	const [state, setState] = createSignal<"idle" | "asked">("idle");
	const [error, setError] = createSignal<string | null>(null);

	async function remove() {
		setState("asked");
		setError(null);
		const response = await sendMessage({
			type: "CURIUS_REMOVE_COPY",
			item: props.item,
		});
		if (!isErrorResponse(response)) return;
		setState("idle");
		setError(response.error);
	}

	return (
		<Show
			fallback={removalStatus(props.settings)}
			when={error() ?? state() === "idle"}
		>
			{error()}{" "}
			<Button onClick={remove} variant="text">
				Remove it there
			</Button>
		</Show>
	);
}

/** Whether Gloss may take back what it put on Curius, sending new saves or not. */
export function canRemoveThere(settings: UserSettings | null): boolean {
	return settings?.savingToCurius === true && settings.curiusSync !== null;
}

/** How a removal that was asked for is getting on. */
export function removalStatus(settings: UserSettings | null): string {
	switch (settings?.curiusSync) {
		case "ok":
			return "Removing it from Curius.";
		case "login":
			return "Still public on Curius. Log in and we'll remove it.";
		default:
			return "Still public on Curius. We'll remove it as soon as we can.";
	}
}

/** Whether nothing is going to Curius at the moment. */
export function isPaused(settings: UserSettings | null): boolean {
	return settings?.curiusSync === "login" || settings?.curiusSync === "trouble";
}

/**
 * Who doesn't see a saved page yet, what it has to do with Curius, and a way to
 * stop it in time. The words are from docs/curius-experience.md.
 */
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
		<output class="g-details mt-1 block empty:hidden">
			<Switch>
				<Match when={failed()}>
					Couldn't turn off saving to Curius.{" "}
					<Button onClick={turnOff} variant="text">
						Try again
					</Button>
				</Match>
				<Match when={props.bookmark.isRemoving()}>
					{removalStatus(props.settings)}
				</Match>
				<Match when={props.bookmark.isHeld()}>
					Only you can see this for the first 30 seconds.{" "}
					<Switch fallback="Change it or undo before then.">
						<Match when={props.bookmark.toCurius() && isPaused(props.settings)}>
							Syncing to Curius is paused.
						</Match>
						<Match when={props.bookmark.toCurius() && props.isFirst}>
							Then it goes to your Curius too, where anyone can see it.{" "}
							<Button onClick={turnOff} variant="text">
								Turn off
							</Button>
						</Match>
					</Switch>
				</Match>
				<Match when={props.isFirst && props.bookmark.curius() === "waiting"}>
					It's going to your Curius too, where anyone can see it.{" "}
					<Button onClick={turnOff} variant="text">
						Turn off
					</Button>
				</Match>
				<Match
					when={
						props.bookmark.curius() === "waiting" && isPaused(props.settings)
					}
				>
					Waiting to go to Curius. Syncing is paused.
				</Match>
				<Match
					when={
						props.bookmark.curius() === "waiting" && props.bookmark.inGrace()
					}
				>
					Not on Curius yet. Change this in the next 30 seconds to keep it off.
				</Match>
				<Match when={props.bookmark.curius() === "waiting"}>
					Waiting to go to Curius.{" "}
					<Button
						disabled={props.bookmark.pending()}
						onClick={props.bookmark.keepInGloss}
						variant="text"
					>
						Keep it in Gloss
					</Button>
				</Match>
				<Match
					when={
						props.bookmark.curius() === "sent" && !props.bookmark.toCurius()
					}
				>
					{/* "Only me" above would suggest it is private everywhere. */}
					Still on Curius.{" "}
					<Show
						when={canRemoveThere(props.settings) && props.bookmark.removable()}
					>
						{(bookmarkId) => (
							<RemoveThere
								item={{ bookmarkId: bookmarkId() }}
								settings={props.settings}
							/>
						)}
					</Show>
				</Match>
				<Match when={props.bookmark.curius() === "sent"}>Also on Curius</Match>
			</Switch>
		</output>
	);
}
