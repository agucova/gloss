/**
 * One message at a time, with what the reader can do about it.
 */

import { createEffect, createSignal, For, onCleanup, Show } from "solid-js";

import { CloseIcon } from "./icons";
import { setToast, toast } from "./store";

const DURATION_MS = 6000;

export function ToastRegion() {
	/** Being read or used, so it must not go away. */
	const [held, setHeld] = createSignal(false);
	createEffect(() => {
		const current = toast();
		if (!current) setHeld(false);
		if (!current || current.sticky || held()) return;
		const timer = setTimeout(
			() => setToast(null),
			current.durationMs ?? DURATION_MS
		);
		onCleanup(() => clearTimeout(timer));
	});

	return (
		<output class="gloss-toast-region">
			<Show when={toast()}>
				{(current) => (
					<div
						class="g-message gloss-toast"
						on:pointerenter={() => setHeld(true)}
						on:pointerleave={() => setHeld(false)}
						on:focusin={() => setHeld(true)}
						on:focusout={() => setHeld(false)}
					>
						<span>{current().message}</span>
						<For each={current().actions}>
							{(action) => (
								<button
									type="button"
									class="g-text-button"
									on:click={() => action.run()}
								>
									{action.label}
								</button>
							)}
						</For>
						<Show when={!current().sticky}>
							<button
								type="button"
								class="g-icon-button gloss-small"
								aria-label="Dismiss"
								on:click={() => setToast(null)}
							>
								<CloseIcon />
							</button>
						</Show>
					</div>
				)}
			</Show>
		</output>
	);
}
