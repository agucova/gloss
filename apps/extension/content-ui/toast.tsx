/**
 * One message at a time, with what the reader can do about it.
 */

import { createEffect, For, onCleanup, Show } from "solid-js";

import { CloseIcon } from "./icons";
import { setToast, toast } from "./store";

const DURATION_MS = 8000;

export function ToastRegion() {
	createEffect(() => {
		const current = toast();
		if (!current || current.sticky) return;
		const timer = setTimeout(() => setToast(null), DURATION_MS);
		onCleanup(() => clearTimeout(timer));
	});

	return (
		<output class="gloss-toast-region">
			<Show when={toast()}>
				{(current) => (
					<div class="gloss-toast">
						<span>{current().message}</span>
						<For each={current().actions}>
							{(action) => (
								<button
									type="button"
									class="gloss-text-button"
									on:click={() => action.run()}
								>
									{action.label}
								</button>
							)}
						</For>
						<Show when={!current().sticky}>
							<button
								type="button"
								class="gloss-icon-button"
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
