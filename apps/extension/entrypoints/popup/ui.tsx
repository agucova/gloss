import type { JSX } from "solid-js";

import clsx from "clsx";
import { splitProps } from "solid-js";

interface ButtonProps extends JSX.ButtonHTMLAttributes<HTMLButtonElement> {
	variant?: "primary" | "outline" | "quiet" | "text";
}

export function Button(props: ButtonProps) {
	const [local, rest] = splitProps(props, ["variant", "class"]);
	return (
		<button
			type="button"
			{...rest}
			class={clsx(
				{
					primary: "g-button g-button-main",
					outline: "g-button",
					quiet:
						"inline-flex min-h-6 cursor-pointer items-center gap-1.5 rounded text-sm font-medium text-soft hover:text-ink disabled:cursor-default disabled:opacity-50",
					text: "g-text-button",
				}[local.variant ?? "primary"],
				local.class
			)}
		/>
	);
}

interface SwitchProps {
	label: string;
	checked: boolean;
	onChange: () => void;
}

export function Switch(props: SwitchProps) {
	return (
		<button
			aria-checked={props.checked}
			aria-label={props.label}
			class="g-switch"
			onClick={() => props.onChange()}
			role="switch"
			title={props.label}
			type="button"
		/>
	);
}

export function SectionTitle(props: { id?: string; children: JSX.Element }) {
	return (
		<h2 class="g-label" id={props.id}>
			{props.children}
		</h2>
	);
}

function Icon(props: { children: JSX.Element; filled?: boolean }) {
	return (
		<svg
			aria-hidden="true"
			fill={props.filled ? "currentColor" : "none"}
			height="16"
			stroke="currentColor"
			stroke-linecap="round"
			stroke-linejoin="round"
			stroke-width="1.75"
			viewBox="0 0 24 24"
			width="16"
		>
			{props.children}
		</svg>
	);
}

export function StarIcon(props: { filled?: boolean }) {
	return (
		<Icon filled={props.filled}>
			<path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
		</Icon>
	);
}

export function ClockIcon() {
	return (
		<Icon>
			<circle cx="12" cy="12" r="9" />
			<path d="M12 7v5l3 2" />
		</Icon>
	);
}

export function CheckIcon() {
	return (
		<Icon>
			<path d="M20 6L9 17l-5-5" />
		</Icon>
	);
}

export function ArrowIcon() {
	return (
		<Icon>
			<path d="M7 17L17 7M8 7h9v9" />
		</Icon>
	);
}

export function ChevronIcon(props: { open: boolean }) {
	return (
		<span class={clsx("transition-transform", props.open ? "rotate-180" : "")}>
			<Icon>
				<path d="M6 9l6 6 6-6" />
			</Icon>
		</span>
	);
}

export function Logo(props: { class?: string }) {
	return (
		<svg
			class={props.class}
			fill="none"
			role="img"
			viewBox="60 20 720 320"
			xmlns="http://www.w3.org/2000/svg"
		>
			<title>Gloss</title>
			<text
				fill="currentColor"
				font-family="Literata, Georgia, serif"
				font-size="236.983"
				font-weight="500"
				letter-spacing="-0.02em"
				x="146"
				y="291.239"
			>
				Gloss
			</text>
			<path d="M87 40L87 312" stroke="currentColor" stroke-width="20" />
		</svg>
	);
}
