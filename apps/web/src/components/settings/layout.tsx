import type { ReactNode, Ref } from "react";

import { cn } from "@gloss/dashboard";

interface SettingsSectionProps {
	/** Also the anchor other pages link to. */
	id: string;
	title: string;
	children: ReactNode;
	ref?: Ref<HTMLElement>;
}

/** A heading beside its settings, or above them where there's no room. */
export function SettingsSection({
	id,
	title,
	children,
	ref,
}: SettingsSectionProps) {
	return (
		<section
			aria-labelledby={`${id}-heading`}
			className="grid scroll-mt-4 gap-x-13 gap-y-4 border-t border-rule py-8.5 min-[920px]:grid-cols-[176px_minmax(0,1fr)]"
			id={id}
			ref={ref}
		>
			<h2 className="g-label" id={`${id}-heading`}>
				{title}
			</h2>
			<div className="min-w-0 space-y-6">{children}</div>
		</section>
	);
}

interface SettingRowProps {
	title: ReactNode;
	description?: ReactNode;
	/** The control's id, which makes the title its label. */
	htmlFor?: string;
	/** Beside its control even on a phone, for switches and short buttons. */
	inline?: boolean;
	children?: ReactNode;
}

/** What a setting is on the left, and the control for it on the right. */
export function SettingRow({
	title,
	description,
	htmlFor,
	inline = false,
	children,
}: SettingRowProps) {
	return (
		<div
			className={cn(
				"flex gap-x-8 gap-y-2",
				inline
					? "items-start justify-between"
					: "flex-col min-[760px]:flex-row min-[760px]:items-start min-[760px]:justify-between"
			)}
		>
			<div className="min-w-0">
				{htmlFor ? (
					<label className="block text-body" htmlFor={htmlFor}>
						{title}
					</label>
				) : (
					<div className="text-body">{title}</div>
				)}
				{description && (
					<p
						className="g-details mt-0.5 text-pretty"
						id={htmlFor && `${htmlFor}-description`}
					>
						{description}
					</p>
				)}
			</div>
			{children}
		</div>
	);
}

interface SettingSelectProps<T extends string> {
	id: string;
	title: string;
	description: ReactNode;
	value: T;
	options: ReadonlyArray<{ value: T; label: string }>;
	onChange: (value: T) => void;
}

export function SettingSelect<T extends string>({
	id,
	title,
	description,
	value,
	options,
	onChange,
}: SettingSelectProps<T>) {
	return (
		<SettingRow description={description} htmlFor={id} title={title}>
			<select
				aria-describedby={`${id}-description`}
				className="g-field min-[760px]:w-52 min-[760px]:shrink-0"
				id={id}
				onChange={(event) => {
					const next = options.find((o) => o.value === event.target.value);
					if (next) onChange(next.value);
				}}
				value={value}
			>
				{options.map((option) => (
					<option key={option.value} value={option.value}>
						{option.label}
					</option>
				))}
			</select>
		</SettingRow>
	);
}
