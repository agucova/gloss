import type { JSX } from "solid-js";

function Icon(props: { size?: number; children: JSX.Element }) {
	return (
		<svg
			aria-hidden="true"
			width={props.size ?? 16}
			height={props.size ?? 16}
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="2"
			stroke-linecap="round"
			stroke-linejoin="round"
		>
			{props.children}
		</svg>
	);
}

export function HighlighterIcon() {
	return (
		<Icon>
			<path d="m9 11-6 6v3h9l3-3" />
			<path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4" />
		</Icon>
	);
}

export function NoteIcon(props: { size?: number }) {
	return (
		<Icon size={props.size}>
			<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
		</Icon>
	);
}

export function TrashIcon() {
	return (
		<Icon size={14}>
			<path d="M3 6h18" />
			<path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
			<path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
		</Icon>
	);
}

export function CloseIcon() {
	return (
		<Icon size={14}>
			<path d="M18 6 6 18" />
			<path d="m6 6 12 12" />
		</Icon>
	);
}

export function BlockIcon() {
	return (
		<Icon>
			<circle cx="12" cy="12" r="10" />
			<path d="m4.93 4.93 14.14 14.14" />
		</Icon>
	);
}
