/**
 * A highlight's notes, shown beside it.
 */

import type { HighlightManager } from "@gloss/anchoring";

import {
	createEffect,
	createMemo,
	createSignal,
	For,
	on,
	onCleanup,
	Match,
	onMount,
	Show,
	Switch,
} from "solid-js";

import type { Id } from "../../../convex/_generated/dataModel";
import type { Comment } from "../utils/messages";

import { WEB_URL } from "../utils/env";
import {
	audienceOf,
	audiences,
	canRemoveCopy,
	type CopyStatus,
	copyStatus,
} from "./audience";
import { CommentContent } from "./comment-content";
import {
	buildCommentTree,
	type CommentThread,
	formatRelativeTime,
} from "./format";
import { chooseSide, getAnchor, placeBox, type Side } from "./geometry";
import { CloseIcon, TrashIcon } from "./icons";
import { NoteInput } from "./note-input";
import { detailsOf, isUnsaved, type PageSession } from "./session";
import {
	comments,
	currentUserId,
	drafts,
	type OpenPanel,
	panel,
	placements,
	setPanel,
	userSettings,
	viewport,
} from "./store";

const CURIUS_URL = "https://curius.app";
const WIDTH = 300;
const MIN_WIDTH = 240;
/** Room to look for beside the text, whatever the thread's current length. */
const TYPICAL_HEIGHT = 200;
const MAX_REPLY_DEPTH = 2;

interface PanelContext {
	manager: HighlightManager;
	session: PageSession;
	onSignIn: () => void;
}

export function CommentPanel(props: PanelContext) {
	return (
		<Show when={panel()}>
			{(open) => (
				<Panel
					open={open()}
					manager={props.manager}
					session={props.session}
					onSignIn={props.onSignIn}
				/>
			)}
		</Show>
	);
}

function Panel(props: PanelContext & { open: OpenPanel }) {
	// oxlint-disable-next-line no-unassigned-vars -- assigned by ref={root}
	let root!: HTMLDivElement;
	let input: HTMLTextAreaElement | undefined;
	const [replyingTo, setReplyingTo] = createSignal<Comment | null>(null);
	const [height, setHeight] = createSignal(140);
	const [position, setPosition] = createSignal<{
		left: number;
		top: number;
		width: number;
	} | null>(null);
	/** Where it was put, and for which highlight and window width. */
	let placed: { id: string; viewWidth: number; side: Side } | null = null;

	const id = () => props.open.highlightId;
	const details = createMemo(() => {
		placements();
		const highlight = props.manager
			.getAll()
			.find((candidate) => candidate.id === id());
		return highlight && detailsOf(highlight);
	});
	const copy = () => details()?.copy ?? {};
	const status = () => {
		const visibility = details()?.visibility;
		return visibility ? copyStatus(visibility, copy()) : null;
	};
	const isCurius = () => details()?.curius !== undefined;
	const isOwn = () =>
		isUnsaved(id()) ||
		(details()?.serverId !== undefined &&
			details()?.userId === currentUserId());
	const notes = () => comments().get(id()) ?? [];
	const close = () => setPanel(null);

	createEffect(
		on(id, (current, previous) => {
			props.manager.setEmphasis("active", current);
			// Being saved gives a highlight a new id without it changing.
			if (previous === undefined || !isUnsaved(previous)) setReplyingTo(null);
			if (!(isUnsaved(current) || isCurius())) {
				void props.session.refreshNotes(current);
			}
		})
	);

	const returnFocusTo = document.activeElement;
	onCleanup(() => {
		props.manager.setEmphasis("active", null);
		if (returnFocusTo instanceof HTMLElement && returnFocusTo.isConnected) {
			returnFocusTo.focus({ preventScroll: true });
		}
	});

	onMount(() => {
		const observer = new ResizeObserver(() => setHeight(root.offsetHeight));
		observer.observe(root);
		onCleanup(() => observer.disconnect());
	});

	createEffect(() => {
		viewport();
		placements();
		const anchor = getAnchor(props.manager, id(), { index: props.open.line });
		// Mid re-render the text can be gone for a moment; stay put.
		if (!anchor) return;
		const { line } = anchor;
		const onScreen = line.bottom > 0 && line.top < window.innerHeight;
		const inUse =
			root.matches(":focus-within, :hover") || drafts.get(id())?.text;
		// Not before it was first shown: opening from the popup scrolls to it.
		if (!(onScreen || inUse) && position()) {
			close();
			return;
		}
		const viewWidth = document.documentElement.clientWidth;
		if (placed?.id !== id() || placed.viewWidth !== viewWidth) {
			const size = {
				minWidth: MIN_WIDTH,
				width: WIDTH,
				height: TYPICAL_HEIGHT,
			};
			placed = { id: id(), viewWidth, side: chooseSide(anchor, size) };
		}
		setPosition(
			placeBox(placed.side, anchor, { width: WIDTH, height: height() })
		);
	});

	return (
		<div
			ref={root}
			id="gloss-comment-panel"
			class="gloss-panel"
			// oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- <dialog> closes and moves focus on its own terms
			role="dialog"
			aria-label={`Highlight by ${isOwn() ? "you" : (details()?.userName ?? "someone")}`}
			tabIndex={-1}
			style={{
				width: `${position()?.width ?? WIDTH}px`,
				left: `${position()?.left ?? 0}px`,
				top: `${position()?.top ?? 0}px`,
				// Not `visibility`, which would keep the note field from taking focus.
				opacity: position() ? undefined : 0,
			}}
			on:keydown={(event: KeyboardEvent) => {
				if (event.key === "Escape") close();
			}}
		>
			<header class="gloss-panel-header">
				<div class="gloss-panel-title">
					<strong>{isOwn() ? "You" : details()?.userName}</strong>
					<Show when={details()?.createdAt}>
						{(createdAt) => (
							<time title={new Date(createdAt()).toLocaleString()}>
								{formatRelativeTime(createdAt())}
							</time>
						)}
					</Show>
				</div>
				<Show when={isOwn() && details()?.visibility}>
					{(visibility) => (
						<select
							class="gloss-visibility"
							aria-label="Who can see this highlight"
							value={audienceOf(visibility(), copy(), userSettings())}
							on:change={(event) => {
								const chosen = audiences(userSettings()).find(
									(audience) => audience.id === event.currentTarget.value
								);
								if (chosen) void props.session.setAudience(id(), chosen);
							}}
						>
							<For each={audiences(userSettings())}>
								{(audience) => (
									<option value={audience.id}>{audience.label}</option>
								)}
							</For>
						</select>
					)}
				</Show>
				<Show when={isOwn()}>
					<DeleteButton
						label={
							canRemoveCopy(copy(), userSettings())
								? "Delete from Gloss and Curius"
								: "Delete"
						}
						onDelete={() => void props.session.remove(id())}
					/>
				</Show>
				<button
					type="button"
					class="gloss-icon-button"
					aria-label="Close"
					on:click={close}
				>
					<CloseIcon />
				</button>
			</header>
			<CopyNote
				status={isOwn() ? status() : null}
				onRemove={
					canRemoveCopy(copy(), userSettings())
						? () =>
								void props.session.removeCuriusCopy(id() as Id<"highlights">)
						: undefined
				}
			/>

			<Show when={notes().length > 0}>
				<div class="gloss-notes">
					<For each={buildCommentTree(notes())}>
						{(thread) => (
							<Thread
								thread={thread}
								depth={0}
								canDeleteAny={isOwn()}
								onReply={(comment) => {
									setReplyingTo(comment);
									input?.focus();
								}}
								onDelete={(comment) =>
									void props.session.deleteNote(id(), comment._id)
								}
							/>
						)}
					</For>
				</div>
			</Show>

			<Show when={comments().get(id()) === null}>
				<p class="gloss-panel-message">Loading notes\u2026</p>
			</Show>

			<Show when={isCurius()}>
				<p class="gloss-panel-message">
					{details()?.userName} is on Curius, so a reply here wouldn't reach
					them.{" "}
					<a
						href={new URL(details()?.curius?.handle ?? "", CURIUS_URL).href}
						target="_blank"
						rel="noopener noreferrer"
					>
						Open on Curius
					</a>
					{" \u00B7 "}
					<a
						href={new URL("/friends#curius", WEB_URL).href}
						target="_blank"
						rel="noopener noreferrer"
					>
						Invite to Gloss
					</a>
				</p>
			</Show>
			<Show when={!(isCurius() || currentUserId())}>
				<p class="gloss-panel-message">
					<button
						type="button"
						class="gloss-text-button"
						on:click={() => props.onSignIn()}
					>
						Sign in
					</button>{" "}
					to add a note.
				</p>
			</Show>
			<Show when={!isCurius() && currentUserId()}>
				<NoteInput
					highlightId={id()}
					waiting={isUnsaved(id())}
					focus={props.open.focusInput}
					replyingTo={replyingTo() && (replyingTo()?.author?.name ?? "someone")}
					onCancelReply={() => setReplyingTo(null)}
					onSearchFriends={(query) => props.session.searchFriends(query)}
					onSend={async (content, mentions) => {
						const problem = await props.session.addNote(
							id(),
							content,
							mentions,
							replyingTo()?._id
						);
						if (!problem) setReplyingTo(null);
						return problem;
					}}
					inputRef={(element) => {
						input = element;
					}}
				/>
			</Show>
		</div>
	);
}

/** Whether a highlight is on Curius too. */
function CopyNote(props: { status: CopyStatus; onRemove?: () => void }) {
	return (
		<Switch>
			<Match when={props.status === "waiting"}>
				<p class="gloss-copy-note">Waiting to go to Curius</p>
			</Match>
			<Match when={props.status === "sent"}>
				<p class="gloss-copy-note">Also on Curius</p>
			</Match>
			<Match when={props.status === "left-behind"}>
				<p class="gloss-copy-note">
					This is still on Curius.
					<Show when={props.onRemove}>
						{(remove) => (
							<button
								type="button"
								class="gloss-text-button"
								on:click={() => remove()()}
							>
								Remove it there
							</button>
						)}
					</Show>
				</p>
			</Match>
		</Switch>
	);
}

/** Asks once more, in place, because deleting takes everyone's notes along. */
function DeleteButton(props: { label: string; onDelete: () => void }) {
	const [confirming, setConfirming] = createSignal(false);
	return (
		<Show
			when={confirming()}
			fallback={
				<button
					type="button"
					class="gloss-icon-button"
					aria-label="Delete highlight"
					title="Delete highlight"
					on:click={() => setConfirming(true)}
				>
					<TrashIcon />
				</button>
			}
		>
			<button
				ref={(element) => queueMicrotask(() => element.focus())}
				type="button"
				aria-label={`Confirm: ${props.label === "Delete" ? "delete highlight" : props.label}`}
				class="gloss-text-button gloss-danger"
				on:blur={() => setConfirming(false)}
				on:click={() => props.onDelete()}
			>
				{props.label}?
			</button>
		</Show>
	);
}

function Thread(props: {
	thread: CommentThread;
	depth: number;
	canDeleteAny: boolean;
	onReply: (comment: Comment) => void;
	onDelete: (comment: Comment) => void;
}) {
	const comment = () => props.thread.comment;
	const isMine = () => comment().authorId === currentUserId();
	return (
		<>
			<article
				class="gloss-note"
				style={{ "margin-left": `${props.depth * 14}px` }}
			>
				<header class="gloss-note-header">
					<strong>
						{isMine() ? "You" : (comment().author?.name ?? "Someone")}
					</strong>
					<time title={new Date(comment()._creationTime).toLocaleString()}>
						{formatRelativeTime(comment()._creationTime)}
					</time>
					<span class="gloss-note-actions">
						<Show when={currentUserId() && props.depth < MAX_REPLY_DEPTH}>
							<button
								type="button"
								class="gloss-text-button"
								on:click={() => props.onReply(comment())}
							>
								Reply
							</button>
						</Show>
						<Show when={isMine() || props.canDeleteAny}>
							<button
								type="button"
								class="gloss-text-button"
								aria-label="Delete note"
								on:click={() => props.onDelete(comment())}
							>
								Delete
							</button>
						</Show>
					</span>
				</header>
				<CommentContent comment={comment()} />
			</article>
			<For each={props.thread.replies}>
				{(reply) => (
					<Thread
						thread={reply}
						depth={props.depth + 1}
						canDeleteAny={props.canDeleteAny}
						onReply={props.onReply}
						onDelete={props.onDelete}
					/>
				)}
			</For>
		</>
	);
}
