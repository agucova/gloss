/**
 * A highlight's notes, shown beside it.
 */

import { type HighlightManager, IGNORE_ATTRIBUTE } from "@gloss/anchoring";
import {
	createEffect,
	createMemo,
	createSignal,
	For,
	on,
	onCleanup,
	onMount,
	Show,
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
	isCopyUnclear,
} from "./audience";
import { CommentContent } from "./comment-content";
import { Face } from "./face";
import { formatRelativeTime, inOrder, savedTime } from "./format";
import {
	chooseSide,
	type Box,
	getAnchor,
	placeThread,
	scrollToFit,
	type Side,
	viewWidth,
} from "./geometry";
import { CloseIcon, TrashIcon } from "./icons";
import { NoteInput } from "./note-input";
import { detailsOf, isUnsaved, type PageSession } from "./session";
import {
	byKeyboard,
	comments,
	currentUserId,
	drafts,
	type OpenPanel,
	panel,
	placements,
	setPanel,
	setPanelBox,
	userSettings,
	viewport,
} from "./store";

const CURIUS_URL = "https://curius.app";
const WIDTH = 320;
const MIN_WIDTH = 240;
/** Room to look for beside the text, whatever the thread's current length. */
const TYPICAL_HEIGHT = 200;
/** Of a long thread, how many of the latest notes to show at first. */
const LATEST = 5;
/** How long the page must hold still before it is scrolled to fit a thread. */
const SETTLE_MS = 80;
/** How long to wait for word on Curius before asking about a deletion. */
const MAX_CHECK_MS = 1500;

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

/** Lengthens the page from outside its layout, while a thread needs room. */
function createSpacer(): { extend: (pixels: number) => void } {
	const spacer = document.createElement("div");
	spacer.setAttribute(IGNORE_ATTRIBUTE, "");
	onCleanup(() => spacer.remove());
	return {
		extend(pixels) {
			const { scrollHeight } = document.documentElement;
			spacer.style.cssText = `all: initial !important; position: absolute !important; left: 0 !important; width: 1px !important; top: ${scrollHeight}px !important; height: ${pixels}px !important; pointer-events: none !important`;
			document.documentElement.append(spacer);
		},
	};
}

function Panel(props: PanelContext & { open: OpenPanel }) {
	// oxlint-disable-next-line no-unassigned-vars -- assigned by ref={root}
	let root!: HTMLDivElement;
	let input: HTMLTextAreaElement | undefined;
	const [replyingTo, setReplyingTo] = createSignal<Comment | null>(null);
	const [height, setHeight] = createSignal(140);
	const [position, setPosition] = createSignal<Box | null>(null);
	const [side, setSide] = createSignal<Side>("right");
	const [confirming, setConfirming] = createSignal(false);
	const [showsAll, setShowsAll] = createSignal(false);
	/** The page has no room left to scroll, so the thread makes do. */
	const [isStuck, setStuck] = createSignal(false);
	const spacer = createSpacer();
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
		return visibility ? copyStatus(visibility, copy(), userSettings()) : null;
	};
	const isCurius = () => details()?.curius !== undefined;
	const isOwn = () =>
		isUnsaved(id()) ||
		(details()?.serverId !== undefined &&
			details()?.userId === currentUserId());
	const notes = createMemo(() => inOrder(comments().get(id()) ?? []));
	const hiddenCount = () => (showsAll() ? 0 : foldable(notes().length));
	const isUnclear = () => isCopyUnclear(copy(), userSettings());
	const deleteLabel = () => {
		if (canRemoveCopy(copy(), userSettings())) {
			return "Delete from Gloss and Curius";
		}
		return isUnclear() ? "Delete from Gloss" : "Delete";
	};
	const askToDelete = async () => {
		if (confirming()) {
			setConfirming(false);
			return;
		}
		if (copy().curius?.state === "sent") {
			await Promise.race([
				props.session.checkCurius(),
				new Promise((resolve) => setTimeout(resolve, MAX_CHECK_MS)),
			]);
		}
		setConfirming(true);
	};
	const close = () => setPanel(null);

	/** For when it closes, and `id` can no longer be read. */
	let lastId = "";
	createEffect(
		on(id, (current, previous) => {
			lastId = current;
			props.manager.setEmphasis("active", current);
			// Being saved gives a highlight a new id without it changing.
			if (previous === undefined || !isUnsaved(previous)) setReplyingTo(null);
			if (!(isUnsaved(current) || isCurius())) {
				void props.session.refreshNotes(current);
			}
			if (current !== previous && copy().curius?.state === "sent") {
				void props.session.checkCurius();
			}
		})
	);

	/** Inside a shadow root, the document only knows of its host. */
	const activeInUi = () =>
		(root?.getRootNode() as ShadowRoot | undefined)?.activeElement;
	onMount(() => {
		const container = root.parentElement;
		const opener = activeInUi() ?? document.activeElement;
		// Taking focus after a click would keep the page's own keys from working.
		if (byKeyboard() && !props.open.focusInput) root.focus();
		const observer = new ResizeObserver(() => setHeight(root.offsetHeight));
		observer.observe(root);
		onCleanup(() => {
			observer.disconnect();
			const hadFocus = root.matches(":focus-within");
			queueMicrotask(() => {
				if (!(hadFocus || byKeyboard())) return;
				const target =
					opener instanceof HTMLElement &&
					opener.isConnected &&
					opener !== document.body
						? opener
						: container?.querySelector<HTMLElement>(
								`[data-highlight="${CSS.escape(lastId)}"], .gloss-skip-link`
							);
				target?.focus({ preventScroll: true });
			});
		});
	});
	onCleanup(() => {
		props.manager.setEmphasis("active", null);
		setPanelBox(null);
	});

	const anchorNow = () =>
		getAnchor(props.manager, id(), { index: props.open.line });

	createEffect(() => {
		viewport();
		placements();
		const anchor = anchorNow();
		// Mid re-render the text can be gone for a moment; stay put.
		if (!anchor) return;
		const width = viewWidth();
		if (placed?.id !== id() || placed.viewWidth !== width) {
			const size = {
				minWidth: MIN_WIDTH,
				width: WIDTH,
				height: TYPICAL_HEIGHT,
			};
			placed = { id: id(), viewWidth: width, side: chooseSide(anchor, size) };
			setSide(placed.side);
			setStuck(false);
		}
		const next = placeThread(
			placed.side,
			anchor,
			{ width: WIDTH, height: height() },
			isStuck()
		);
		const isBelow = placed.side === "below";
		const { top, bottom } = isBelow
			? { top: anchor.passage.top, bottom: next.top + height() }
			: anchor.line;
		const onScreen = bottom > 0 && top < window.innerHeight;
		const inUse =
			root.matches(":focus-within, :hover") || drafts.get(id())?.text;
		// Not before it was first shown: opening from the popup scrolls to it.
		if (!(onScreen || inUse) && position()) {
			close();
			return;
		}
		setPosition(next);
		setPanelBox({ ...next, height: height() });
	});

	// Bring a thread below its passage into view, when it opens or grows. After
	// that the reader may scroll it anywhere.
	let fittedHeight = 0;
	createEffect(() => {
		viewport();
		const tall = height();
		if (side() !== "below" || tall <= fittedHeight) return;
		const timer = setTimeout(() => {
			const anchor = anchorNow();
			if (!anchor) return;
			fittedHeight = tall;
			setStuck(!scrollToFit(anchor, tall, spacer.extend));
		}, SETTLE_MS);
		onCleanup(() => clearTimeout(timer));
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
				"max-height": `${position()?.height ?? 420}px`,
				// Not `visibility`, which would keep the note field from taking focus.
				opacity: position() ? undefined : 0,
			}}
			on:keydown={(event: KeyboardEvent) => {
				if (event.key === "Escape") close();
			}}
		>
			<header class="gloss-panel-header">
				<Face
					personId={isOwn() ? (currentUserId() ?? "you") : details()?.personId}
					name={details()?.userName ?? "Someone"}
					image={details()?.userImage}
					size={24}
				/>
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
				<Show when={isOwn()}>
					<button
						type="button"
						class="g-icon-button"
						aria-label="Delete highlight"
						title="Delete highlight"
						aria-expanded={confirming()}
						on:click={() => void askToDelete()}
					>
						<TrashIcon />
					</button>
				</Show>
				<button
					type="button"
					class="g-icon-button"
					aria-label="Close"
					title="Close"
					on:click={close}
				>
					<CloseIcon />
				</button>
			</header>
			<Show when={confirming()}>
				<ConfirmDelete
					label={deleteLabel()}
					isUnclear={isUnclear()}
					onCancel={() => setConfirming(false)}
					onDelete={() => void props.session.remove(id())}
				/>
			</Show>
			<Show when={isOwn() && details()?.visibility}>
				{(visibility) => (
					<div class="gloss-seen-by">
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
						<CopyNote
							status={status()}
							onRemove={
								canRemoveCopy(copy(), userSettings())
									? () =>
											void props.session.removeCuriusCopy(
												id() as Id<"highlights">
											)
									: undefined
							}
						/>
					</div>
				)}
			</Show>

			<Show when={notes().length > 0}>
				<div class="gloss-notes">
					<Show when={hiddenCount() > 0}>
						<button
							type="button"
							class="g-text-button gloss-fold"
							on:click={() => setShowsAll(true)}
						>
							Show {hiddenCount()} earlier comments
						</button>
					</Show>
					<For each={notes().slice(hiddenCount())}>
						{({ note, answers }) => (
							<Note
								note={note}
								to={answers && (answers.author?.name ?? "Someone")}
								canDelete={isOwn() || note.authorId === currentUserId()}
								onReply={() => {
									setReplyingTo(note);
									input?.focus();
								}}
								onDelete={() => void props.session.deleteNote(id(), note._id)}
							/>
						)}
					</For>
				</div>
			</Show>

			<Show when={comments().get(id()) === null}>
				<p class="gloss-panel-message">Loading comments\u2026</p>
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
						class="g-text-button"
						on:click={() => props.onSignIn()}
					>
						Sign in
					</button>{" "}
					to add a comment.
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

/** How many of the earliest notes to fold away. One alone isn't worth it. */
function foldable(count: number): number {
	return count > LATEST + 1 ? count - LATEST : 0;
}

const COPY_NOTES: Record<Exclude<CopyStatus, null>, string> = {
	waiting: "Waiting to go to Curius",
	sent: "Also on Curius",
	"left-behind": "This is still on Curius.",
	removing: "Removing it from Curius",
	"removing-later":
		"Still public on Curius. We'll remove it as soon as we can.",
	"removing-after-login": "Still public on Curius. Log in and we'll remove it.",
};

/** Whether a highlight is on Curius too. */
function CopyNote(props: { status: CopyStatus; onRemove?: () => void }) {
	return (
		<Show when={props.status}>
			{(status) => (
				<p class="gloss-copy-note">
					{COPY_NOTES[status()]}{" "}
					<Show when={status() === "left-behind" && props.onRemove}>
						{(remove) => (
							<button
								type="button"
								class="g-text-button"
								on:click={() => remove()()}
							>
								Remove it there
							</button>
						)}
					</Show>
				</p>
			)}
		</Show>
	);
}

/** Asks once more, in place, because deleting takes everyone's notes along. */
function ConfirmDelete(props: {
	label: string;
	isUnclear: boolean;
	onCancel: () => void;
	onDelete: () => void;
}) {
	return (
		<div class="gloss-confirm">
			<button
				ref={(element) => queueMicrotask(() => element.focus())}
				type="button"
				aria-label={`Confirm: ${props.label === "Delete" ? "delete highlight" : props.label}`}
				class="g-button g-button-bad g-button-small"
				on:click={() => props.onDelete()}
			>
				{props.label}?
			</button>
			<button
				type="button"
				class="g-text-button"
				on:click={() => props.onCancel()}
			>
				Keep it
			</button>
			<Show when={props.isUnclear}>
				<p class="gloss-copy-note">We couldn't check Curius.</p>
			</Show>
		</div>
	);
}

function Note(props: {
	note: Comment;
	/** Name of the person this answers. */
	to: string | undefined;
	canDelete: boolean;
	onReply: () => void;
	onDelete: () => void;
}) {
	const author = () => props.note.author?.name ?? "Someone";
	const isMine = () => props.note.authorId === currentUserId();
	return (
		<article class="gloss-note">
			<Face
				personId={props.note.authorId}
				name={author()}
				image={props.note.author?.image}
				size={20}
			/>
			<div class="gloss-note-body">
				<header class="gloss-note-header">
					<strong>{isMine() ? "You" : author()}</strong>
					<time title={new Date(savedTime(props.note)).toLocaleString()}>
						{formatRelativeTime(savedTime(props.note))}
					</time>
					<span class="gloss-note-actions">
						<Show when={currentUserId()}>
							<button
								type="button"
								class="g-text-button"
								on:click={() => props.onReply()}
							>
								Reply
							</button>
						</Show>
						<Show when={props.canDelete}>
							<button
								type="button"
								class="g-text-button"
								aria-label="Delete comment"
								on:click={() => props.onDelete()}
							>
								Delete
							</button>
						</Show>
					</span>
				</header>
				<CommentContent comment={props.note} to={props.to} />
			</div>
		</article>
	);
}
