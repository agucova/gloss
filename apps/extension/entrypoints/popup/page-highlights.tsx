import clsx from "clsx";
import { For, Show, createResource } from "solid-js";

import { sendTabMessage } from "../../utils/messages";
import { Button, SectionTitle } from "./ui";

interface PageHighlightsProps {
	tabId: number;
	/** Changes when Gloss is turned on or off here. */
	enabled: boolean;
}

export function PageHighlights(props: PageHighlightsProps) {
	const [highlights] = createResource(
		() => props.enabled && { tabId: props.tabId },
		async ({ tabId }) =>
			(await sendTabMessage(tabId, { type: "GET_PAGE_HIGHLIGHTS" })) ?? null
	);

	async function reveal(id: string) {
		await sendTabMessage(props.tabId, { type: "SCROLL_TO_HIGHLIGHT", id });
		window.close();
	}

	async function reload() {
		await browser.tabs.reload(props.tabId);
		window.close();
	}

	return (
		<section
			aria-labelledby="on-this-page"
			class="border-t border-border px-4 py-3"
		>
			<SectionTitle id="on-this-page">On this page</SectionTitle>
			<Show
				fallback={<p class="mt-1.5 text-[13px]">Gloss is off for this site.</p>}
				when={props.enabled}
			>
				<Show when={!highlights.loading}>
					<Show
						fallback={
							<div class="mt-1.5 flex items-center justify-between gap-3">
								<p class="text-[13px]">Reload to highlight on this page.</p>
								<Button onClick={reload} variant="quiet">
									Reload
								</Button>
							</div>
						}
						when={highlights()}
					>
						{(loaded) => (
							<ul class="-mx-2 mt-1 max-h-56 overflow-y-auto">
								<For
									each={loaded().highlights}
									fallback={
										<li class="px-2 py-0.5 text-[13px]">
											{loaded().incomplete
												? "Some highlights didn't load."
												: "Select some text to highlight it."}
										</li>
									}
								>
									{(highlight) => (
										<li>
											<button
												class="flex w-full cursor-pointer gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-secondary disabled:cursor-default disabled:opacity-60"
												disabled={!highlight.anchored}
												onClick={() => reveal(highlight.id)}
												title={
													highlight.anchored
														? undefined
														: "This text is no longer on the page"
												}
												type="button"
											>
												<span
													class={clsx(
														"w-0.5 shrink-0 rounded-full",
														highlight.isOwn
															? "bg-highlight-own"
															: "bg-highlight-friend"
													)}
												/>
												<span class="line-clamp-2 text-[13px] leading-snug">
													{highlight.text}
												</span>
											</button>
										</li>
									)}
								</For>
								<Show
									when={loaded().incomplete && loaded().highlights.length > 0}
								>
									<li class="px-2 py-1 text-xs text-muted-foreground">
										There may be more that didn't load.
									</li>
								</Show>
							</ul>
						)}
					</Show>
				</Show>
			</Show>
		</section>
	);
}
