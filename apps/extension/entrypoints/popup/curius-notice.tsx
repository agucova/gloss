import { type PauseCause, pauseNotice } from "@gloss/curius/copy";
import { Show, createResource } from "solid-js";

import { WEB_URL } from "../../utils/env";
import { isErrorResponse, sendMessage } from "../../utils/messages";
import { Button } from "./ui";

/** `since` of the pause that was dismissed. A new pause has a new one. */
const DISMISSED_KEY = "curius.dismissedPause";

function toCause(state: string): PauseCause | null {
	return state === "login" || state === "unreachable" || state === "changed"
		? state
		: null;
}

async function loadPause() {
	const status = await sendMessage({ type: "CURIUS_GET_STATUS" });
	if (isErrorResponse(status) || !status.connected || !status.sync) return null;
	const { state, waiting, since } = status.sync;
	const cause = toCause(state);
	if (!cause) return null;
	const stored = await browser.storage.local.get(DISMISSED_KEY);
	return stored[DISMISSED_KEY] === since ? null : { cause, waiting, since };
}

/** One quiet line while syncing with Curius is paused. */
export function CuriusNotice() {
	const [pause, { mutate }] = createResource(() =>
		loadPause().catch(() => null)
	);

	async function dismiss(since: number) {
		await browser.storage.local.set({ [DISMISSED_KEY]: since });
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
							onClick={() => dismiss(current().since)}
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
