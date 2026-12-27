import {
	Match,
	Show,
	Switch as Choose,
	createEffect,
	createResource,
	createSignal,
	onCleanup,
} from "solid-js";

import {
	loadDisabledDomains,
	saveDisabledDomains,
} from "../../content-ui/domain-settings";
import { onAuthChange } from "../../utils/auth-state";
import { WEB_URL } from "../../utils/env";
import { sendMessage, sendTabMessage } from "../../utils/messages";
import { openInOrdinaryWindow } from "../../utils/ordinary-window";
import { initTheme } from "../../utils/theme";
import { CuriusNotice } from "./curius-notice";
import {
	classifyPage,
	findCurrentTab,
	mayAsk,
	savesOnOpen,
} from "./current-page";
import { FriendsHere } from "./friends-here";
import { SavePanel } from "./save-panel";
import { Settings } from "./settings";
import { ArrowIcon, Button, ChevronIcon, Logo, Switch } from "./ui";

void initTheme();

/** The Gloss homepage. Reachable here even where it isn't the new tab page. */
const HOME_PATH = "/newtab.html";

async function openTab(url: string) {
	await browser.tabs.create({ url });
	window.close();
}

async function loadPage() {
	const tab = await findCurrentTab();
	const kind = classifyPage(tab?.url);
	if (tab?.id === undefined || kind.kind === "unsupported") return null;
	const [{ metadata }, disabled] = await Promise.all([
		sendMessage({ type: "GET_PAGE_METADATA", tabId: tab.id }),
		loadDisabledDomains(),
	]);
	return {
		...kind,
		tabId: tab.id,
		incognito: tab.incognito || browser.extension.inIncognitoContext,
		metadata,
		enabled: !disabled.includes(kind.domain),
	};
}

export default function App() {
	const [auth, { refetch: refetchAuth }] = createResource(() =>
		sendMessage({ type: "GET_AUTH_STATUS" })
	);
	const [page, { mutate: setPage }] = createResource(loadPage);
	const [settingsOpen, setSettingsOpen] = createSignal(false);
	const [needsReload, setNeedsReload] = createSignal(false);
	/**
	 * Pressing the toolbar button saves the page. Settled once, as the popup
	 * opens: signing in or turning Gloss on later isn't asking to save. Nor is
	 * opening it in a private window or on a private network.
	 */
	const [opened, setOpened] = createSignal<{ toSave: boolean } | null>(null);

	/** Known even on pages Gloss doesn't work on. */
	const [isPrivateWindow] = createResource(async () => {
		const tab = await findCurrentTab();
		return tab?.incognito || browser.extension.inIncognitoContext;
	});

	onCleanup(onAuthChange(() => void refetchAuth()));

	const user = () => auth.latest?.user?.name ?? null;
	const offline = () => auth.latest?.reason === "unreachable";

	createEffect(() => {
		if (opened() || !auth.latest || page.state !== "ready") return;
		if (isPrivateWindow.loading) return;
		setOpened({
			toSave: savesOnOpen({
				signedIn: user() !== null,
				offline: offline(),
				page: page() ?? null,
			}),
		});
	});

	async function signIn() {
		const url = `${WEB_URL}/login`;
		if (!isPrivateWindow()) return await openTab(url);
		await openInOrdinaryWindow(url);
		window.close();
	}

	async function toggleSite() {
		const current = page();
		if (!current) return;
		const enabled = !current.enabled;
		const others = (await loadDisabledDomains()).filter(
			(domain) => domain !== current.domain
		);
		await saveDisabledDomains(enabled ? others : [...others, current.domain]);
		const applied = await sendTabMessage(current.tabId, {
			type: "SET_SITE_ENABLED",
			enabled,
		});
		setNeedsReload(current.scriptable && !applied?.ok);
		setPage({ ...current, enabled });
	}

	return (
		<div class="flex max-h-[600px] flex-col">
			<main class="min-h-0 flex-1 overflow-y-auto">
				<Show when={needsReload()}>
					<p class="bg-secondary px-4 py-2 text-xs">
						Reload the page to apply this.
					</p>
				</Show>
				<Show when={opened() && user() && !offline()}>
					<CuriusNotice fromPrivateWindow={isPrivateWindow() ?? false} />
				</Show>
				<Show when={offline()}>
					<output class="flex items-center justify-between gap-3 bg-secondary px-4 py-2 text-xs">
						<span>Can't reach Gloss right now.</span>
						<Button
							class="text-xs"
							onClick={() => refetchAuth()}
							variant="quiet"
						>
							Try again
						</Button>
					</output>
				</Show>

				<Show
					fallback={<p class="px-4 py-6 text-sm text-soft">Loading…</p>}
					when={opened()}
				>
					<Choose>
						<Match when={!user() && !offline()}>
							<section class="px-4 pt-5 pb-6">
								<Logo class="-ml-0.5 h-7 w-auto" />
								<p class="mt-3 mb-4">
									Sign in to save pages and highlight as you read.
								</p>
								<Button onClick={signIn}>Sign in</Button>
								<Show when={isPrivateWindow()}>
									<p class="g-details mt-3">
										This opens in an ordinary window. Gloss uses one account for
										the whole browser.
									</p>
								</Show>
							</section>
						</Match>
						<Match when={!page()}>
							<section class="px-4 py-6">
								<h1 class="text-xl leading-tight">Gloss works on web pages</h1>
								<p class="mt-1.5 text-sm text-soft">
									Open an article to save it or highlight it.
								</p>
							</section>
						</Match>
						<Match when={page()}>
							{(current) => (
								<>
									{/* Offline we can't tell whether the page is saved, and
									    where Gloss is off it doesn't ask. A page saved as the
									    popup opened keeps its Undo when Gloss is turned off. */}
									<Show
										when={!offline() && (current().enabled || opened()?.toSave)}
									>
										<SavePanel
											domain={current().domain}
											incognito={current().incognito}
											isPrivate={current().isPrivate}
											metadata={current().metadata}
											saveNow={opened()?.toSave === true}
										/>
									</Show>
									<Show when={current().scriptable}>
										<Show when={!offline() && mayAsk(current())}>
											<FriendsHere
												enabled={current().enabled}
												tabId={current().tabId}
												url={current().metadata.url}
												userId={auth.latest?.user?._id ?? null}
											/>
										</Show>
										<div class="flex items-center justify-between gap-3 border-t border-rule px-4 py-2.5 text-sm">
											<span class="min-w-0 truncate">
												Gloss on {current().domain}
											</span>
											<Switch
												checked={current().enabled}
												label="Gloss on this site"
												onChange={toggleSite}
											/>
										</div>
									</Show>
								</>
							)}
						</Match>
					</Choose>
				</Show>

				<footer class="border-t border-border">
					<div class="flex items-center justify-between px-4 py-2.5">
						<Button
							onClick={() => openTab(browser.runtime.getURL(HOME_PATH))}
							variant="quiet"
						>
							Open Gloss <ArrowIcon />
						</Button>
						<Button
							aria-expanded={settingsOpen()}
							onClick={() => setSettingsOpen(!settingsOpen())}
							variant="quiet"
						>
							Settings <ChevronIcon open={settingsOpen()} />
						</Button>
					</div>
					<Show when={settingsOpen()}>
						<Settings
							currentDomain={page()?.domain ?? null}
							fromPrivateWindow={isPrivateWindow() ?? false}
							user={user()}
						/>
					</Show>
				</footer>
			</main>
		</div>
	);
}
