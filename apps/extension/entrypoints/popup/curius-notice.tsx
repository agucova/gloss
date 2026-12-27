import { type PauseCause, pauseNotice } from "@gloss/curius/copy";
import { Show, createResource } from "solid-js";

import { WEB_URL } from "../../utils/env";
import { isErrorResponse, sendMessage } from "../../utils/messages";
import { Button } from "./ui";

/** The pause that was dismissed. A new one, or a new removal, shows again. */
const DISMISSED_KEY = "curius.dismissedPause";

function toCause(state: string): PauseCause | null {
	return state === "login" || state === "unreachable" || state === "changed"
		? state
		: null;
}

async function loadPause(fromPrivateWindow: boolean) {
	const status = await sendMessage({
		type: "CURIUS_GET_STATUS",
		fromPrivateWindow,
	});
	if (isErrorResponse(status) || !status.connected || !status.sync) return null;
	const { state, waiting, removing, since } = status.sync;
	const cause = toCause(state);
	if (!cause) return null;
	const stored = await browser.storage.local.get(DISMISSED_KEY);
	const key = `${since}${removing > 0 ? ":removing" : ""}`;
	// Earlier versions stored the number alone.
	return String(stored[DISMISSED_KEY]) === key
		? null
		: { cause, waiting, removing, key };
}

/** One quiet line while syncing with Curius is paused. */
export function CuriusNotice(props: { fromPrivateWindow: boolean }) {
	const [pause, { mutate }] = createResource(() =>
		loadPause(props.fromPrivateWindow).catch(() => null)
	);

	async function dismiss(key: string) {
		await browser.storage.local.set({ [DISMISSED_KEY]: key });
		mutate(null);
	}

	return (
		<Show when={pause()}>
			{(current) => {
				const notice = () => pauseNotice(current());
				return (
					<output class="flex items-start gap-3 bg-secondary px-4 py-2 text-xs">
						<p class="flex-1">
							{notice().text}{" "}
							<a
								class="underline underline-offset-2"
								href={new URL(notice().link.href, WEB_URL).href}
								rel="noopener"
								target="_blank"
							>
								{notice().link.label}
							</a>
						</p>
						<Button
							aria-label="Dismiss"
							class="text-xs"
							onClick={() => dismiss(current().key)}
							variant="quiet"
						>
							×
						</Button>
					</output>
				);
			}}
		</Show>
	);
}
