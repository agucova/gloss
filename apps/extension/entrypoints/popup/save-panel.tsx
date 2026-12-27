import {
	For,
	Show,
	createEffect,
	createResource,
	createSignal,
} from "solid-js";

import type { Audience } from "../../content-ui/audience";
import type { PageMetadata } from "../../utils/metadata";

import { sendMessage } from "../../utils/messages";
import { createBookmark } from "./bookmark";
import { CuriusCopy } from "./curius-copy";
import {
	confirmedSettings,
	currentAudience,
	pageAudiences,
} from "./page-audience";
import { TagInput } from "./tag-input";
import { Button, CheckIcon, ClockIcon, StarIcon, ToggleButton } from "./ui";

/** Title of the page, and everything to do with saving it. */
export function SavePanel(props: { metadata: PageMetadata; domain: string }) {
	const [response, { refetch: refetchSettings }] = createResource(() =>
		sendMessage({ type: "SYNC_USER_SETTINGS" }).catch(() => undefined)
	);
	const settings = () => confirmedSettings(response.latest);
	const [chosen, setChosen] = createSignal<string | null>(null);
	const choices = () => pageAudiences(settings());
	const audience = () => currentAudience(settings(), chosen());

	const bookmark = createBookmark(() => props.metadata, audience);
	const busy = () => bookmark.loading() || bookmark.pending();

	const [iconBroken, setIconBroken] = createSignal(false);
	const [isFirstSend, setIsFirstSend] = createSignal(false);
	const [leftOnCurius, setLeftOnCurius] = createSignal(false);

	createEffect(() => {
		if (!bookmark.toCurius() || settings()?.firstSendShown !== false) return;
		if (isFirstSend()) return;
		setIsFirstSend(true);
		void sendMessage({ type: "CURIUS_MARK_FIRST_SEND_SHOWN" });
	});

	async function remove() {
		const wasSent = bookmark.curius() === "sent";
		await bookmark.remove();
		setLeftOnCurius(wasSent && !bookmark.saved());
	}

	return (
		<section class="px-4 py-4">
			<div class="flex items-start gap-2.5">
				<Show when={props.metadata.favicon && !iconBroken()}>
					<img
						alt=""
						class="mt-0.5 size-4 shrink-0 rounded-sm"
						onError={() => setIconBroken(true)}
						src={props.metadata.favicon ?? undefined}
					/>
				</Show>
				<p class="line-clamp-2 text-sm leading-snug font-medium">
					{props.metadata.title || props.domain}
				</p>
			</div>

			<Show when={!busy() && !bookmark.saved()}>
				<AudiencePicker
					audience={audience()}
					choices={choices()}
					loading={response.loading}
					onChoose={setChosen}
				/>
			</Show>

			<div class="mt-3 flex gap-2">
				<Show
					fallback={
						<Button
							class="flex-1"
							disabled={busy()}
							onClick={() => bookmark.save()}
						>
							Save page
						</Button>
					}
					when={bookmark.saved()}
				>
					<Button
						class="flex-1"
						disabled={busy()}
						onClick={remove}
						title="Remove from your library"
						variant="outline"
					>
						<CheckIcon /> Saved
					</Button>
				</Show>
				<ToggleButton
					disabled={busy()}
					label="Read later"
					onClick={bookmark.toggleReadLater}
					pressed={bookmark.isReadLater()}
					pressedClass="bg-read-later-bg text-read-later-text"
				>
					<ClockIcon />
				</ToggleButton>
				<ToggleButton
					disabled={busy()}
					label="Favorite"
					onClick={bookmark.toggleFavorite}
					pressed={bookmark.isFavorite()}
					pressedClass="bg-favorite-bg text-favorite-text"
				>
					<StarIcon filled={bookmark.isFavorite()} />
				</ToggleButton>
			</div>

			<Show when={bookmark.saved()}>
				<CuriusCopy
					bookmark={bookmark}
					isFirst={isFirstSend()}
					onTurnedOff={() => {
						setIsFirstSend(false);
						void refetchSettings();
					}}
				/>
				<TagInput
					disabled={busy()}
					onChange={bookmark.setTags}
					tags={bookmark.tags()}
				/>
			</Show>
			<Show when={leftOnCurius() && !bookmark.saved()}>
				<p class="mt-2 text-xs text-muted-foreground">
					Deleted from Gloss. It's still on Curius.{" "}
					<a
						class="underline underline-offset-2"
						href="https://curius.app"
						rel="noopener noreferrer"
						target="_blank"
					>
						Open Curius
					</a>
				</p>
			</Show>
			<Show when={bookmark.error()}>
				<p class="mt-2 text-xs text-destructive" role="alert">
					{bookmark.error()}
				</p>
			</Show>
		</section>
	);
}

interface AudiencePickerProps {
	audience: Audience | null;
	choices: Audience[];
	loading: boolean;
	onChoose: (id: string) => void;
}

/** Says who will see the page, before it is saved. */
function AudiencePicker(props: AudiencePickerProps) {
	return (
		<div class="mt-3 text-xs text-muted-foreground">
			<Show
				fallback={
					<p>
						{props.loading
							? "Checking who can see it…"
							: "Couldn't check your settings. This page won't go to Curius."}
					</p>
				}
				when={props.audience}
			>
				{(audience) => (
					<>
						<label class="flex items-center gap-2">
							Who can see it
							<select
								class="rounded-md border border-border bg-background px-1.5 py-1 text-foreground"
								onChange={(event) => props.onChoose(event.currentTarget.value)}
								value={audience().id}
							>
								<For each={props.choices}>
									{(choice) => (
										<option value={choice.id}>{choice.label}</option>
									)}
								</For>
							</select>
						</label>
						<Show when={audience().toCurius}>
							<p class="mt-1">Read later stays in Gloss.</p>
						</Show>
					</>
				)}
			</Show>
		</div>
	);
}
