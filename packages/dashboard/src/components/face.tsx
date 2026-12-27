/** @jsxImportSource react */
import { type CSSProperties, useState } from "react";

import type { Person } from "../types";
import type { PersonColors } from "../utils/shared-colors";

import { usePersonColors } from "../hooks/use-person-colors";
import { cn } from "../utils/cn";
import { initials } from "../utils/initials";
import { personStyle } from "../utils/person-color";

interface FaceProps {
	person: Person;
	size?: 16 | 20 | 24 | 32 | 48 | 80;
	/** When people are shown together and two would match, or for the reader. */
	color?: number | "you";
	/** How many initials stand in for a photo. */
	letters?: 1 | 2;
	className?: string;
}

/** Decorative: the person's name is always beside it, or in its label. */
export function Face({
	person,
	size = 24,
	color,
	letters = size < 20 ? 1 : 2,
	className,
}: FaceProps) {
	const colors = usePersonColors([person._id]);
	const [broken, setBroken] = useState<string>();
	const style = {
		"--s": `${size}px`,
		...personStyle(color ?? colors.get(person._id) ?? 0),
	} as CSSProperties;
	const { image, name } = person;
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
			{initials(name, letters)}
		</span>
	);
}

const MAX_FACES = 4;

interface FaceStackProps {
	people: readonly Person[];
	colors: PersonColors;
}

/** Up to four overlapping faces, then how many more there are. */
export function FaceStack({ people, colors }: FaceStackProps) {
	const hidden = people.length - MAX_FACES;
	return (
		<span aria-hidden="true" className="flex shrink-0 items-center pl-0.5">
			{people.slice(0, MAX_FACES).map((person) => (
				<Face
					className="not-first:-ml-1"
					color={colors.get(person._id)}
					key={person._id}
					// The next face would cover a second one.
					letters={people.length > 1 ? 1 : 2}
					person={person}
				/>
			))}
			{hidden > 0 && <span className="g-details ml-2">+{hidden}</span>}
		</span>
	);
}
