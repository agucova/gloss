/**
 * Where notes are written, with @-mention completion.
 */

import { createEffect, createSignal, For, onMount, Show } from "solid-js";

import type { Id } from "../../../convex/_generated/dataModel";
import type { Friend } from "../utils/messages";

import { collectMentions } from "./comment-text";
import { CloseIcon } from "./icons";
import { type Draft, drafts } from "./store";

const MAX_INPUT_HEIGHT = 140;
const SEND_KEYS = navigator.platform.startsWith("Mac")
	? "\u2318 Return"
	: "Ctrl Enter";

export function NoteInput(props: {
	highlightId: string;
	/** The highlight is still being saved, so notes cannot be sent yet. */
	waiting: boolean;
	focus: boolean;
	replyingTo: string | null;
	onCancelReply: () => void;
	onSearchFriends: (query: string) => Promise<Friend[]>;
	onSend: (content: string, mentions: Id<"users">[]) => Promise<string | null>;
	inputRef: (element: HTMLTextAreaElement) => void;
}) {
	// oxlint-disable-next-line no-unassigned-vars -- assigned by ref={input}
	let input!: HTMLTextAreaElement;
	const [sending, setSending] = createSignal(false);
	/** Send was pressed before there was a highlight to comment on. */
	const [queued, setQueued] = createSignal(false);
	const [error, setError] = createSignal<string | null>(null);
	const [friends, setFriends] = createSignal<Friend[]>([]);
	const [selected, setSelected] = createSignal(0);
	const [empty, setEmpty] = createSignal(true);
	let mentionStart = -1;
	let searches = 0;

	const draft = (): Draft => {
		const current = drafts.get(props.highlightId) ?? {
			text: "",
			mentions: new Map(),
		};
		drafts.set(props.highlightId, current);
		return current;
	};

	const sync = () => {
		draft().text = input.value;
		setEmpty(input.value.trim() === "");
		input.style.height = "auto";
		const height = Math.min(input.scrollHeight + 2, MAX_INPUT_HEIGHT);
		input.style.height = `${height}px`;
	};

	onMount(() => {
		props.inputRef(input);
		input.value = draft().text;
		sync();
		if (props.focus) input.focus({ preventScroll: true });
	});

	const closeMentions = () => {
		searches++;
		setFriends([]);
	};

	const updateMentions = async () => {
		const before = input.value.slice(0, input.selectionStart);
		const query = /(?:^|\s)@([^\s@]*)$/.exec(before)?.[1];
		if (query === undefined) {
			closeMentions();
			return;
		}
		mentionStart = before.length - query.length - 1;
		const current = ++searches;
		const found = await props.onSearchFriends(query);
		// Answers can arrive out of order while typing.
		if (current !== searches) return;
		setSelected(0);
		setFriends(found);
	};

	const pick = (friend: Friend) => {
		const mention = `@${friend.name} `;
		const rest = input.value.slice(input.selectionStart);
		input.value = input.value.slice(0, mentionStart) + mention + rest;
		const caret = mentionStart + mention.length;
		input.setSelectionRange(caret, caret);
		draft().mentions.set(friend.name, friend._id);
		closeMentions();
		sync();
		input.focus();
	};

	const send = async () => {
		const content = input.value.trim();
		if (!content || sending()) return;
		if (props.waiting) {
			setQueued(true);
			return;
		}
		setQueued(false);
		setSending(true);
		setError(null);
		const problem = await props.onSend(
			content,
			collectMentions(content, draft().mentions)
		);
		setSending(false);
		if (problem) {
			setError(problem);
		} else {
			drafts.delete(props.highlightId);
			input.value = "";
			sync();
		}
		input.focus();
	};

	createEffect(() => {
		if (queued() && !props.waiting) void send();
	});

	const onKeyDown = (event: KeyboardEvent) => {
		// Enter also confirms a composed character in many languages.
		if (event.isComposing) return;
		const options = friends();
		if (options.length > 0) {
			const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
			if (step) {
				event.preventDefault();
				setSelected((i) => (i + step + options.length) % options.length);
				return;
			}
			const friend = options[selected()];
			if (friend && (event.key === "Enter" || event.key === "Tab")) {
				event.preventDefault();
				pick(friend);
				return;
			}
			if (event.key === "Escape") {
				event.stopPropagation();
				closeMentions();
				return;
			}
		}
		if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
			event.preventDefault();
			void send();
		}
	};

	const label = () => (props.replyingTo ? "Write a reply" : "Write a comment");

	return (
		<div class="gloss-input-area">
			<Show when={props.replyingTo}>
				{(name) => (
					<div class="gloss-replying">
						<span>Replying to {name()}</span>
						<button
							type="button"
							class="g-icon-button gloss-small"
							aria-label="Cancel reply"
							on:click={() => props.onCancelReply()}
						>
							<CloseIcon />
						</button>
					</div>
				)}
			</Show>
			<Show when={friends().length > 0}>
				{/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- completes a textarea, which <datalist> cannot */}
				<div class="g-menu gloss-mentions" id="gloss-mentions" role="listbox">
					<For each={friends()}>
						{(friend, i) => (
							// The input keeps focus and points here by id.
							// oxlint-disable-next-line jsx-a11y/click-events-have-key-events
							<div
								id={`gloss-mention-${i()}`}
								// oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
								role="option"
								tabIndex={-1}
								aria-selected={i() === selected()}
								class="g-menu-item"
								on:mousedown={(event) => event.preventDefault()}
								on:click={() => pick(friend)}
							>
								{friend.name}
								<Show when={friend.username}>
									<span class="gloss-muted"> @{friend.username}</span>
								</Show>
							</div>
						)}
					</For>
				</div>
			</Show>
			<textarea
				class="g-field"
				ref={input}
				rows="1"
				aria-label={label()}
				placeholder={`${label()}\u2026`}
				readOnly={sending()}
				aria-controls="gloss-mentions"
				aria-activedescendant={
					friends().length > 0 ? `gloss-mention-${selected()}` : undefined
				}
				on:keydown={onKeyDown}
				on:input={() => {
					setError(null);
					// Still writing after all.
					setQueued(false);
					sync();
					void updateMentions();
				}}
				on:blur={closeMentions}
			/>
			<div class="gloss-input-footer">
				<span class="gloss-error" role="alert">
					{error()}
				</span>
				<button
					type="button"
					class="g-button g-button-main g-button-small"
					title={SEND_KEYS}
					disabled={empty() || sending() || queued()}
					on:click={() => void send()}
				>
					{sending() || queued() ? "Sending\u2026" : "Send"}
				</button>
			</div>
		</div>
	);
}
