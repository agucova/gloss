import { Match, Show, Switch, createResource, onCleanup } from "solid-js";

import type { MessageResponse } from "../../utils/messages";

import { WEB_URL } from "../../utils/env";
import { isErrorResponse, sendMessage } from "../../utils/messages";
import { openInOrdinaryWindow } from "../../utils/ordinary-window";
import { Button, SectionTitle } from "./ui";

const REFRESH_MS = 2000;

type Connected = Extract<
	MessageResponse<"CURIUS_GET_STATUS">,
	{ connected: true }
>;

/** Shows the connection. Connecting and managing it happen on the web app. */
export function CuriusSection(props: { fromPrivateWindow: boolean }) {
	const [status, { refetch }] = createResource(() =>
		sendMessage({
			type: "CURIUS_GET_STATUS",
			fromPrivateWindow: props.fromPrivateWindow,
		})
	);
	const loaded = () => {
		const current = status.latest;
		return current && !isErrorResponse(current) ? current : null;
	};
	const connection = () => {
		const current = loaded();
		return current?.connected ? current : null;
	};

	const timer = setInterval(() => {
		if (connection()?.lastImportStatus === "running") void refetch();
	}, REFRESH_MS);
	onCleanup(() => clearInterval(timer));

	async function openWeb(path: string) {
		const url = `${WEB_URL}${path}`;
		if (props.fromPrivateWindow) await openInOrdinaryWindow(url);
		else await browser.tabs.create({ url });
		window.close();
	}

	return (
		<Show when={loaded()}>
			<div>
				<SectionTitle>Curius</SectionTitle>
				<div class="mt-2 text-[13px]">
					<Show
						fallback={
							<>
								<Button
									class="w-full"
									onClick={() => openWeb("/connect/curius")}
									variant="outline"
								>
									Connect Curius
								</Button>
								<Show when={props.fromPrivateWindow}>
									<p class="g-details mt-2">
										Connecting needs an ordinary window, so this opens in one.
									</p>
								</Show>
							</>
						}
						when={connection()}
					>
						{(current) => (
							<div class="flex items-start justify-between gap-3">
								<div>
									<p>
										Connected as {current().name}, @{current().handle}
									</p>
									<ImportState status={current()} />
								</div>
								<Button
									onClick={() => openWeb("/settings#curius")}
									variant="quiet"
								>
									Manage
								</Button>
							</div>
						)}
					</Show>
				</div>
			</div>
		</Show>
	);
}

function ImportState(props: { status: Connected }) {
	const done = () => props.status.linksProcessed ?? 0;
	const progress = () => {
		const { expectedLinks } = props.status;
		return expectedLinks
			? `${done()} of ${expectedLinks} pages`
			: `${done()} pages`;
	};
	return (
		<output class="mt-1 block text-muted-foreground">
			<Switch>
				<Match when={props.status.lastImportStatus === "running"}>
					Bringing over your library: {progress()}
				</Match>
				<Match when={props.status.lastImportStatus === "failed"}>
					The import stopped at {done()} pages. Those are in Gloss. Importing
					again picks up the rest.
				</Match>
			</Switch>
		</output>
	);
}
