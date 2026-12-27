import { cn } from "@gloss/dashboard";

const AVATAR_COLORS = [
	"bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300",
	"bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300",
	"bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300",
	"bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300",
	"bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300",
	"bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300",
	"bg-teal-100 text-teal-700 dark:bg-teal-900/40 dark:text-teal-300",
	"bg-pink-100 text-pink-700 dark:bg-pink-900/40 dark:text-pink-300",
];

const SIZES = {
	xs: "size-6 text-[10px]",
	sm: "size-9 text-xs",
	lg: "size-20 text-2xl",
};

function colorFor(name: string) {
	let hash = 0;
	for (const char of name) {
		hash = (hash * 31 + (char.codePointAt(0) ?? 0)) % 1_000_003;
	}
	return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

function initialsFor(name: string) {
	const words = name.trim().split(/\s+/);
	const first = [...(words[0] ?? "")];
	const last = words.length > 1 ? [...(words.at(-1) ?? "")] : first.slice(1);
	return `${first[0] ?? "?"}${last[0] ?? ""}`.toUpperCase();
}

interface AvatarProps {
	name: string;
	image?: string | null;
	size?: keyof typeof SIZES;
	className?: string;
}

/** Decorative: always rendered next to the person's name. */
export function Avatar({ name, image, size = "sm", className }: AvatarProps) {
	if (image) {
		return (
			<img
				alt=""
				className={cn(
					"shrink-0 rounded-full object-cover",
					SIZES[size],
					className
				)}
				referrerPolicy="no-referrer"
				src={image}
			/>
		);
	}
	return (
		<span
			aria-hidden="true"
			className={cn(
				"flex shrink-0 items-center justify-center rounded-full font-medium select-none",
				colorFor(name),
				SIZES[size],
				className
			)}
		>
			{initialsFor(name)}
		</span>
	);
}
