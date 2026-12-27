import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Without this, tailwind-merge takes the custom sizes for text colours and
// drops them whenever a colour follows.
const merge = extendTailwindMerge({
	extend: {
		classGroups: { "font-size": [{ text: ["reading", "body", "meta"] }] },
	},
});

/** Merge Tailwind classes, with later ones winning. */
export function cn(...inputs: ClassValue[]) {
	return merge(clsx(inputs));
}
