/**
 * Shared utilities for comment UI components.
 * Used by both comment-panel.ts and margin-annotations.ts.
 */

import type { Id } from "../../../convex/_generated/dataModel";
import type { Comment, Friend } from "../utils/messages";

// ============================================================================
// Markdown rendering
// ============================================================================

/**
 * Escape HTML special characters.
 */
export function escapeHtml(text: string): string {
	const div = document.createElement("div");
	div.textContent = text;
	return div.innerHTML;
}

/**
 * Schemes a comment link may use. Anything else — `javascript:`, `data:`,
 * `vbscript:`, or a scheme a future browser adds — is refused, so a link in
 * someone else's comment cannot run code in the page the reader is on.
 * Relative and protocol-relative URLs are refused too: the comment renders
 * inside an arbitrary third-party page, so they would resolve against
 * whatever site the reader happens to be on rather than anything meaningful.
 */
const SAFE_LINK_SCHEMES = new Set(["http:", "https:", "mailto:"]);

/**
 * Returns an escaped href safe to interpolate into an anchor, or null when the
 * URL should not be linked at all.
 */
export function safeLinkHref(url: string): string | null {
	const trimmed = url.trim();
	let parsed: URL;
	try {
		parsed = new URL(trimmed);
	} catch {
		return null;
	}
	if (!SAFE_LINK_SCHEMES.has(parsed.protocol)) return null;
	return escapeHtml(parsed.href);
}

/**
 * Simple markdown renderer for comments.
 * Supports: **bold**, *italic*, `code`, [links](url), @mentions
 */
export function renderMarkdown(text: string): string {
	let html = escapeHtml(text);

	// Bold: **text**
	html = html.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");

	// Italic: *text*
	html = html.replace(/\*(.+?)\*/g, "<em>$1</em>");

	// Code: `text`
	html = html.replace(/`(.+?)`/g, "<code>$1</code>");

	// Links: [text](url). The href is rebuilt through safeLinkHref rather than
	// interpolated, because escapeHtml only neutralizes the quoting that would
	// break out of the attribute — it leaves the URL's scheme intact, and a
	// `javascript:` href would then execute in the host page on click. Comment
	// bodies are authored by other people, so this is reachable by anyone whose
	// comments the reader can see.
	html = html.replace(
		/\[(.+?)\]\((.+?)\)/g,
		(match, label: string, url: string) => {
			const href = safeLinkHref(url);
			if (!href) return match;
			return `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`;
		}
	);

	// @mentions
	html = html.replace(/@(\w+)/g, '<span class="gloss-mention">@$1</span>');

	// Line breaks
	html = html.replace(/\n/g, "<br>");

	return html;
}

// ============================================================================
// Time formatting
// ============================================================================

/**
 * Format a timestamp as relative time.
 */
export function formatRelativeTime(timestamp?: string | number | Date): string {
	if (timestamp === undefined || timestamp === null) {
		return "";
	}

	const date = new Date(timestamp);
	const now = new Date();
	const diffMs = now.getTime() - date.getTime();
	const diffSeconds = Math.floor(diffMs / 1000);
	const diffMinutes = Math.floor(diffSeconds / 60);
	const diffHours = Math.floor(diffMinutes / 60);
	const diffDays = Math.floor(diffHours / 24);

	if (diffSeconds < 60) {
		return "just now";
	}
	if (diffMinutes < 60) {
		return `${diffMinutes}m ago`;
	}
	if (diffHours < 24) {
		return `${diffHours}h ago`;
	}
	if (diffDays < 30) {
		return `${diffDays}d ago`;
	}

	return date.toLocaleDateString();
}

// ============================================================================
// Mention handling
// ============================================================================

/** State for mention dropdown handling */
export interface MentionState {
	query: string;
	startPos: number;
	selectedIndex: number;
	friends: Friend[];
}

/**
 * Handle mention dropdown keyboard navigation.
 * Returns true if the event was handled.
 */
export function handleMentionKeydown(
	e: KeyboardEvent,
	state: MentionState,
	input: HTMLTextAreaElement,
	dropdown: HTMLElement
): boolean {
	if (dropdown.style.display === "none" || state.friends.length === 0) {
		return false;
	}

	switch (e.key) {
		case "ArrowDown":
			e.preventDefault();
			state.selectedIndex = Math.min(
				state.selectedIndex + 1,
				state.friends.length - 1
			);
			updateMentionSelection(dropdown, state.selectedIndex);
			return true;

		case "ArrowUp":
			e.preventDefault();
			state.selectedIndex = Math.max(state.selectedIndex - 1, 0);
			updateMentionSelection(dropdown, state.selectedIndex);
			return true;

		case "Enter":
		case "Tab": {
			e.preventDefault();
			const friend = state.friends[state.selectedIndex];
			if (friend) {
				insertMention(input, state.startPos, friend);
				hideMentionDropdown(dropdown);
			}
			return true;
		}

		case "Escape":
			hideMentionDropdown(dropdown);
			return true;

		default:
			return false;
	}
}

/**
 * Show the mention dropdown.
 */
export function showMentionDropdown(
	dropdown: HTMLElement,
	friends: Friend[],
	selectedIndex: number,
	onSelect: (friend: Friend) => void
): void {
	dropdown.replaceChildren();
	dropdown.style.display = "block";

	for (let i = 0; i < friends.length; i++) {
		const friend = friends[i];
		const item = document.createElement("div");
		item.className = `gloss-mention-item${i === selectedIndex ? " selected" : ""}`;
		item.textContent = friend.name || "Unknown";
		item.addEventListener("click", () => onSelect(friend));
		dropdown.appendChild(item);
	}
}

/**
 * Hide the mention dropdown.
 */
export function hideMentionDropdown(dropdown: HTMLElement): void {
	dropdown.style.display = "none";
	dropdown.replaceChildren();
}

/**
 * Update selection in mention dropdown.
 */
export function updateMentionSelection(
	dropdown: HTMLElement,
	selectedIndex: number
): void {
	const items = dropdown.querySelectorAll(".gloss-mention-item");
	items.forEach((item, i) => {
		item.classList.toggle("selected", i === selectedIndex);
	});
}

/**
 * Insert a mention into the input.
 */
export function insertMention(
	input: HTMLTextAreaElement,
	startPos: number,
	friend: Friend
): void {
	const before = input.value.slice(0, startPos);
	const after = input.value.slice(input.selectionStart || 0);
	const mention = `@${friend.name} `;

	input.value = before + mention + after;
	const newPos = before.length + mention.length;
	input.setSelectionRange(newPos, newPos);
	input.focus();
}

/**
 * Extract mention user IDs from content.
 */
export function extractMentions(
	content: string,
	knownFriends: Friend[]
): Id<"users">[] {
	const mentionRegex = /@(\w+)/g;
	const mentions: Id<"users">[] = [];

	for (const match of content.matchAll(mentionRegex)) {
		const name = match[1];
		const friend = knownFriends.find(
			(f) => f.name?.toLowerCase() === name?.toLowerCase()
		);
		if (friend) {
			mentions.push(friend._id);
		}
	}

	return [...new Set(mentions)];
}

// ============================================================================
// Comment threading
// ============================================================================

export interface CommentThread {
	comment: Comment;
	replies: CommentThread[];
}

/**
 * Build a tree structure from a flat comments list.
 */
export function buildCommentTree(comments: Comment[]): CommentThread[] {
	const byId = new Map<Id<"comments">, CommentThread>();
	const roots: CommentThread[] = [];

	for (const comment of comments) {
		byId.set(comment._id, { comment, replies: [] });
	}

	for (const comment of comments) {
		const node = byId.get(comment._id);
		if (!node) continue;
		if (comment.parentId && byId.has(comment.parentId)) {
			byId.get(comment.parentId)?.replies.push(node);
		} else {
			roots.push(node);
		}
	}

	const sortByDate = (a: CommentThread, b: CommentThread) =>
		a.comment._creationTime - b.comment._creationTime;

	roots.sort(sortByDate);
	for (const node of byId.values()) {
		node.replies.sort(sortByDate);
	}

	return roots;
}
