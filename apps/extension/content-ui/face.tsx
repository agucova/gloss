import { initials } from "@gloss/dashboard/utils/initials";
import { createSignal, Show } from "solid-js";

import { pageStyleOf, styleOf } from "./people";

/** Someone's photo or initials. Always beside their name, or in a label. */
export function Face(props: {
	personId: string | undefined;
	name: string;
	image?: string | null;
	size: number;
	/** Directly on the page rather than in one of Gloss's panels. */
	onPage?: boolean;
}) {
	const [broken, setBroken] = createSignal<string | null>(null);
	const style = () => ({
		"--s": `${props.size}px`,
		...(props.onPage ? pageStyleOf : styleOf)(props.personId),
	});
	return (
		<Show
			when={props.image !== broken() && props.image}
			fallback={
				<span aria-hidden="true" class="g-face" style={style()}>
					{initials(props.name, props.size < 20 ? 1 : 2)}
				</span>
			}
		>
			{(image) => (
				<img
					class="g-face"
					style={style()}
					src={image()}
					alt=""
					draggable={false}
					referrerPolicy="no-referrer"
					on:error={() => setBroken(image())}
				/>
			)}
		</Show>
	);
}
