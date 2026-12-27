import type { JSX } from "solid-js";

import clsx from "clsx";
import { splitProps } from "solid-js";

const FOCUS =
	"outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background";

interface ButtonProps extends JSX.ButtonHTMLAttributes<HTMLButtonElement> {
	variant?: "primary" | "outline" | "quiet";
}

export function Button(props: ButtonProps) {
	const [local, rest] = splitProps(props, ["variant", "class"]);
	return (
		<button
			type="button"
			{...rest}
			class={clsx(
				"inline-flex cursor-pointer items-center justify-center gap-1.5 text-[13px] font-medium transition-colors disabled:cursor-default disabled:opacity-60",
				FOCUS,
				{
					primary:
						"rounded-lg bg-primary px-3.5 py-2 text-primary-foreground hover:opacity-90",
					outline:
						"rounded-lg border border-border px-3.5 py-2 text-foreground hover:bg-secondary",
					quiet: "rounded text-muted-foreground hover:text-foreground",
				}[local.variant ?? "primary"],
				local.class
			)}
		/>
	);
}

interface ToggleButtonProps {
	label: string;
	pressed: boolean;
	disabled?: boolean;
	/** Colors while pressed. */
	pressedClass: string;
	onClick: () => void;
	children: JSX.Element;
}

/** An icon button that stays on or off. */
export function ToggleButton(props: ToggleButtonProps) {
	return (
		<button
			aria-label={props.label}
			aria-pressed={props.pressed}
			class={clsx(
				"flex size-9 cursor-pointer items-center justify-center rounded-lg border transition-colors disabled:cursor-default disabled:opacity-60",
				FOCUS,
				props.pressed
					? clsx("border-transparent", props.pressedClass)
					: "border-border text-muted-foreground hover:bg-secondary hover:text-foreground"
			)}
			disabled={props.disabled}
			onClick={() => props.onClick()}
			title={props.label}
			type="button"
		>
			{props.children}
		</button>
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
			class={clsx(
				"relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors",
				FOCUS,
				props.checked ? "bg-primary" : "bg-muted-foreground/40"
			)}
			onClick={() => props.onChange()}
			role="switch"
			title={props.label}
			type="button"
		>
			<span
				class={clsx(
					"inline-block size-4 rounded-full bg-background shadow-sm transition-transform",
					props.checked ? "translate-x-[18px]" : "translate-x-0.5"
				)}
			/>
		</button>
	);
}

export function SectionTitle(props: { id?: string; children: JSX.Element }) {
	return (
		<h2 class="text-xs font-medium text-muted-foreground" id={props.id}>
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
				font-family="Satoshi"
				font-size="236.983"
				font-weight="bold"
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
