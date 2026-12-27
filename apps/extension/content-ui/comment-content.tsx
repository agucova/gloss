import { For, type JSX, Show } from "solid-js";

import type { Comment } from "../utils/messages";

import { parseCommentText, type TextToken } from "./comment-text";

function renderToken(token: TextToken): JSX.Element {
	switch (token.type) {
		case "text":
			return token.text;
		case "code":
			return <code>{token.text}</code>;
		case "mention":
			return <span class="gloss-mention">{token.text}</span>;
		case "strong":
			return <strong>{token.children.map(renderToken)}</strong>;
		case "em":
			return <em>{token.children.map(renderToken)}</em>;
		case "link":
			return (
				<a href={token.href} target="_blank" rel="noopener noreferrer">
					{token.children.map(renderToken)}
				</a>
			);
	}
}

export function CommentContent(props: {
	comment: Comment;
	/** Name of the person this answers. */
	to?: string;
}) {
	const tokens = () =>
		parseCommentText(
			props.comment.content,
			props.comment.mentions.map(({ name }) => name)
		);
	const isNamed = () => props.comment.content.startsWith(`@${props.to}`);
	return (
		<div class="gloss-note-content">
			<Show when={props.to && !isNamed()}>
				<span class="gloss-mention">{props.to}</span>{" "}
			</Show>
			<For each={tokens()}>{renderToken}</For>
		</div>
	);
}
