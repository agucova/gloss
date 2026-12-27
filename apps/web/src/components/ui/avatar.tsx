import type { CSSProperties } from "react";

import { cn } from "@gloss/dashboard";
import { initials } from "@gloss/dashboard/utils/initials";
import { personColor, personStyle } from "@gloss/dashboard/utils/person-color";
import { useState } from "react";

const SIZES = { xs: 24, sm: 32, md: 48, lg: 80 };

interface AvatarProps {
	/** Decides the color. See `personKey`. Use "you" for the reader. */
	personId: string | undefined;
	name: string;
	image?: string | null;
	size?: keyof typeof SIZES;
	className?: string;
}

/** Decorative: always rendered next to the person's name. */
export function Avatar({
	personId,
	name,
	image,
	size = "sm",
	className,
}: AvatarProps) {
	const [broken, setBroken] = useState<string | null>(null);
	const style = {
		"--s": `${SIZES[size]}px`,
		...personStyle(personId === "you" ? "you" : personColor(personId)),
	} as CSSProperties;

	if (image && image !== broken) {
		return (
			<img
				alt=""
				className={cn("g-face", className)}
				onError={() => setBroken(image)}
				referrerPolicy="no-referrer"
				src={image}
				style={style}
			/>
		);
	}
	return (
		<span aria-hidden="true" className={cn("g-face", className)} style={style}>
			{initials(name)}
		</span>
	);
}
