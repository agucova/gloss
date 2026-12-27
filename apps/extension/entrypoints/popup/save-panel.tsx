import {
	For,
	Match,
	Show,
	Switch,
	createEffect,
	createResource,
	createSignal,
} from "solid-js";

import type { PageMetadata } from "../../utils/metadata";

import { type Audience, audienceOf } from "../../content-ui/audience";
import { sendMessage } from "../../utils/messages";
import { createBookmark } from "./bookmark";
import {
	canRemoveThere,
	CuriusCopy,
	isPaused,
	RemoveThere,
} from "./curius-copy";
import {
	confirmedSettings,
	currentAudience,
	pageAudiences,
	quietPageAudiences,
	savedPageAudiences,
	savedWhen,
} from "./page-audience";
import { TagInput } from "./tag-input";
import { Button, CheckIcon, ClockIcon, StarIcon } from "./ui";

interface SavePanelProps {
	metadata: PageMetadata;
	domain: string;
	/**
	 * In a private window, or on a private network. Nothing is asked about the
	 * page before it is saved, and then it starts out as "Only me".
	 */
	incognito: boolean;
	isPrivate: boolean;
	/** Save the page straight away, unless it is saved already. */
	saveNow: boolean;
}

/** Whether the page is saved and who can see it, then what it is. */
export function SavePanel(props: SavePanelProps) {
	const [response, { refetch: refetchSettings }] = createResource(() =>
		sendMessage({ type: "SYNC_USER_SETTINGS" }).catch(() => undefined)
	);
	const settings = () => confirmedSettings(response.latest);
	const [chosen, setChosen] = createSignal<string | null>(
		props.isPrivate || props.incognito ? "private" : null
	);
	const isQuiet = () => props.isPrivate || props.incognito;
	const choices = () =>
		isQuiet() ? quietPageAudiences(settings()) : pageAudiences(settings());
	/** Who will see it once it is saved. */
	const nextAudience = () =>
		currentAudience(settings(), chosen()) ??
		(isQuiet() ? (choices()[0] ?? null) : null);

	const bookmark = createBookmark(() => props.metadata, nextAudience, {
		lookUp: !isQuiet(),
	});
	const busy = () => bookmark.loading() || bookmark.pending();

	const [isFirstSend, setIsFirstSend] = createSignal(false);
	const [leftOnCurius, setLeftOnCurius] = createSignal<string | null>(null);
	const [autoSaveDone, setAutoSaveDone] = createSignal(!props.saveNow);
	let saveButton: HTMLButtonElement | undefined;

	/*
	 * Only when it is certain that the page isn't saved, and who would see it.
	 * Otherwise the button is there, and says what we couldn't check.
	 */
	createEffect(() => {
		if (autoSaveDone() || bookmark.loading() || response.loading) return;
		setAutoSaveDone(true);
		if (bookmark.saved() || bookmark.error() || !nextAudience()) return;
		void bookmark.saveInPassing();
	});

	createEffect(() => {
		if (!bookmark.toCurius() || settings()?.firstSendShown !== false) return;
		// While paused, the line says that instead.
		if (isPaused(settings())) return;
		if (isFirstSend()) return;
		setIsFirstSend(true);
		void sendMessage({ type: "CURIUS_MARK_FIRST_SEND_SHOWN" });
	});

	const savedAudienceId = () =>
		audienceOf(
			bookmark.visibility() ?? "public",
			{ toCurius: bookmark.toCurius() },
			settings()
		);

	async function remove() {
		const wasSent = bookmark.curius() === "sent";
		const isOurs = bookmark.removable() !== null;
		// Saving it again should give it back as it was.
		setChosen(savedAudienceId());
		setLeftOnCurius(null);
		await bookmark.remove();
		if (bookmark.saved()) return;
		saveButton?.focus();
		if (!wasSent) return;
		// Ours, yet not left over: highlights from Gloss are keeping it there.
		setLeftOnCurius(
			isOurs && !bookmark.leftOnCurius()
				? "It's still on Curius, with your highlights."
				: "It's still on Curius."
		);
	}

	return (
		<section class="px-4 pt-3 pb-4">
			<div class="flex min-h-8 flex-wrap items-center gap-x-1.5 text-sm font-semibold">
				<output class="flex items-center gap-1.5">
					<Switch fallback="Not saved.">
						<Match when={bookmark.saved()}>
							<CheckIcon />
							{bookmark.justSaved()
								? "Saved."
								: `Saved ${savedWhen(bookmark.savedAt() ?? 0)}.`}
						</Match>
						<Match when={bookmark.loading() || !autoSaveDone()}>
							Checking…
						</Match>
						<Match when={bookmark.pending()}>Saving…</Match>
						<Match when={bookmark.wasDeleted()}>Deleted from Gloss.</Match>
						<Match when={isQuiet() && !bookmark.wasUndone()}>
							<span class="font-normal">
								Gloss doesn't check pages{" "}
								{props.incognito
									? "in private windows."
									: "on private networks."}
							</span>
						</Match>
					</Switch>
				</output>
				<Show when={bookmark.saved()}>
					<SavedAudience
						choices={savedPageAudiences(
							settings(),
							!bookmark.isImported() && !bookmark.isReadLater()
						)}
						disabled={busy()}
						id={savedAudienceId()}
						onChoose={(audience) => bookmark.setAudience(audience)}
					/>
					<Button
						class="ml-auto"
						disabled={busy()}
						onClick={remove}
						variant="text"
					>
						{bookmark.justSaved() ? "Undo" : "Delete"}
					</Button>
				</Show>
			</div>

			<Show when={bookmark.saved()}>
				<CuriusCopy
					bookmark={bookmark}
					isFirst={isFirstSend()}
					onTurnedOff={() => {
						setIsFirstSend(false);
						void refetchSettings();
					}}
					settings={settings()}
				/>
			</Show>
			<Show when={leftOnCurius() && !bookmark.saved()}>
				<p class="g-details mt-1">
					{leftOnCurius()}{" "}
					<Show
						when={canRemoveThere(settings()) && bookmark.leftOnCurius()}
						keyed
					>
						{({ urlHash }) => (
							<RemoveThere item={{ urlHash }} settings={settings()} />
						)}
					</Show>
				</p>
			</Show>
			<Show when={bookmark.error()}>
				<p class="mt-1 text-sm text-bad" role="alert">
					{bookmark.error()}
				</p>
			</Show>

			<h1 class="mt-2 line-clamp-3 text-xl leading-tight text-pretty wrap-anywhere">
				{props.metadata.title || props.domain}
			</h1>
			<p class="g-details mt-1 truncate">{props.domain}</p>

			<Show
				fallback={
					<Show when={!busy() && autoSaveDone()}>
						<AudiencePicker
							audience={nextAudience()}
							choices={choices()}
							loading={response.loading}
							onChoose={setChosen}
						/>
					</Show>
				}
				when={bookmark.saved()}
			>
				<TagInput
					disabled={busy()}
					onChange={bookmark.setTags}
					tags={bookmark.tags()}
				/>
			</Show>

			<div class="mt-3 flex items-center gap-2">
				<Show when={!bookmark.saved()}>
					<Button
						class="flex-1"
						disabled={busy() || !autoSaveDone()}
						onClick={() => bookmark.save()}
						ref={(element) => {
							saveButton = element;
						}}
					>
						Save page
					</Button>
				</Show>
				<Button
					aria-pressed={bookmark.isReadLater()}
					disabled={busy()}
					onClick={bookmark.toggleReadLater}
					variant="outline"
				>
					<ClockIcon /> Read later
				</Button>
				<button
					aria-label="Favorite"
					aria-pressed={bookmark.isFavorite()}
					class="g-icon-button ml-auto"
					disabled={busy()}
					onClick={bookmark.toggleFavorite}
					title="Favorite"
					type="button"
				>
					<StarIcon filled={bookmark.isFavorite()} />
				</button>
			</div>
		</section>
	);
}

interface SavedAudienceProps {
	id: string;
	/** Empty while the person's settings are unknown. */
	choices: Audience[];
	disabled: boolean;
	onChoose: (audience: Audience) => Promise<void> | undefined;
}

/** Who can see the saved page. Changes it at once. */
function SavedAudience(props: SavedAudienceProps) {
	async function choose(select: HTMLSelectElement) {
		const choice = props.choices.find(({ id }) => id === select.value);
		if (choice) await props.onChoose(choice);
		// The server has the last word, also if it refused or couldn't be reached.
		select.value = props.id;
	}

	return (
		<Show when={props.choices.length > 0}>
			<AudienceSelect
				choices={props.choices}
				disabled={props.disabled}
				id={props.id}
				label="Who can see it"
				onChange={choose}
			/>
		</Show>
	);
}

interface AudienceSelectProps {
	id: string;
	choices: Audience[];
	disabled?: boolean;
	label: string;
	onChange: (select: HTMLSelectElement) => void;
}

function AudienceSelect(props: AudienceSelectProps) {
	return (
		<select
			aria-label={props.label}
			class="field-sizing-content min-h-8 min-w-0 cursor-pointer rounded-md bg-transparent px-1 text-sm font-semibold text-act hover:bg-wash disabled:cursor-default"
			disabled={props.disabled}
			onChange={(event) => props.onChange(event.currentTarget)}
		>
			<For each={props.choices}>
				{(choice) => (
					<option selected={choice.id === props.id} value={choice.id}>
						{choice.label}
					</option>
				)}
			</For>
		</select>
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
		<div class="mt-3 text-sm text-soft">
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
						<div class="flex items-center gap-1">
							<span aria-hidden="true">Who can see it</span>
							<AudienceSelect
								choices={props.choices}
								label="Who can see it"
								id={audience().id}
								onChange={(select) => props.onChoose(select.value)}
							/>
						</div>
						<Show when={audience().toCurius}>
							<p class="mt-1">Read later stays in Gloss.</p>
						</Show>
					</>
				)}
			</Show>
		</div>
	);
}
