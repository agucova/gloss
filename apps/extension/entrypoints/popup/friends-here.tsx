import { initials } from "@gloss/dashboard/utils/initials";
import { personColors, personStyle } from "@gloss/dashboard/utils/person-color";
import {
	For,
	Match,
	Show,
	Switch,
	createResource,
	createSignal,
} from "solid-js";

import {
	isErrorResponse,
	sendMessage,
	sendTabMessage,
} from "../../utils/messages";
import { type Person, summarize } from "./people-here";
import { Button } from "./ui";

const FACES = 4;

interface FriendsHereProps {
	tabId: number;
	url: string;
	userId: string | null;
	/** Changes when Gloss is turned on or off here. */
	enabled: boolean;
}

/** Which friends were on this page, and a way to what they marked. */
export function FriendsHere(props: FriendsHereProps) {
	const [here] = createResource(
		() => props.enabled && { tabId: props.tabId, url: props.url },
		async ({ tabId, url }) => {
			const [onPage, loaded] = await Promise.all([
				sendTabMessage(tabId, { type: "GET_PAGE_HIGHLIGHTS" }),
				sendMessage({ type: "LOAD_HIGHLIGHTS", url }).catch(() => null),
			]);
			return summarize(
				onPage ?? null,
				loaded && !isErrorResponse(loaded) ? loaded : null,
				props.userId
			);
		}
	);

	async function show(id: string) {
		await sendTabMessage(props.tabId, { type: "SCROLL_TO_HIGHLIGHT", id });
		window.close();
	}

	async function reload() {
		await browser.tabs.reload(props.tabId);
		window.close();
	}

	return (
		<Show when={props.enabled && here()}>
			{(current) => (
				<section
					aria-label="On this page"
					class="flex items-center gap-3 border-t border-rule px-4 py-3 text-sm"
				>
					<Faces people={current().people} />
					<p class="min-w-0 flex-1">
						<Switch
							fallback={
								current().incomplete
									? "Some highlights didn't load."
									: "Select some text to highlight it."
							}
						>
							<Match when={current().summary}>{current().summary}</Match>
							<Match when={current().needsReload}>
								Reload to highlight on this page.
							</Match>
						</Switch>{" "}
						<Show when={current().summary && current().incomplete}>
							<span class="text-soft">
								There may be more that didn't load.{" "}
							</span>
						</Show>
						<Show when={current().showId} keyed>
							{(id) => (
								<Button onClick={() => show(id)} variant="text">
									Show them
								</Button>
							)}
						</Show>
						<Show when={current().needsReload}>
							<Button onClick={reload} variant="text">
								Reload
							</Button>
						</Show>
					</p>
				</section>
			)}
		</Show>
	);
}

/** Decorative: the sentence beside them has the names. */
function Faces(props: { people: Person[] }) {
	const colors = () => personColors(props.people.map(({ id }) => id));
	return (
		<Show when={props.people.length > 0}>
			<div aria-hidden="true" class="flex shrink-0 items-center gap-1.5 pl-1">
				<For each={props.people.slice(0, FACES)}>
					{(person) => (
						<Face color={colors().get(person.id) ?? 0} person={person} />
					)}
				</For>
				<Show when={props.people.length > FACES}>
					<span class="g-details">+{props.people.length - FACES}</span>
				</Show>
			</div>
		</Show>
	);
}

function Face(props: { person: Person; color: number }) {
	const [broken, setBroken] = createSignal(false);
	const style = () => ({ "--s": "28px", ...personStyle(props.color) });
	return (
		<Show
			fallback={
				<span class="g-face" style={style()}>
					{initials(props.person.name)}
				</span>
			}
			when={!broken() && props.person.image}
		>
			{(image) => (
				<img
					alt=""
					class="g-face"
					onError={() => setBroken(true)}
					referrerpolicy="no-referrer"
					src={image()}
					style={style()}
				/>
			)}
		</Show>
	);
}
