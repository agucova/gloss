import {
	Match,
	Show,
	Switch as Choose,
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
import { initTheme } from "../../utils/theme";
import { CuriusNotice } from "./curius-notice";
import { classifyPage, findCurrentTab } from "./current-page";
import { PageHighlights } from "./page-highlights";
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

	onCleanup(onAuthChange(() => void refetchAuth()));

	const user = () => auth.latest?.user?.name ?? null;
	const offline = () => auth.latest?.reason === "unreachable";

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
			<header class="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
				<Logo class="h-5 w-auto shrink-0" />
				<Show when={page()?.scriptable && page()}>
					{(current) => (
						<div class="flex min-w-0 items-center gap-2">
							<span class="truncate text-xs text-muted-foreground">
								{current().domain}
							</span>
							<Switch
								checked={current().enabled}
								label="Gloss on this site"
								onChange={toggleSite}
							/>
						</div>
					)}
				</Show>
			</header>

			<main class="min-h-0 flex-1 overflow-y-auto">
				<Show when={needsReload()}>
					<p class="bg-secondary px-4 py-2 text-xs">
						Reload the page to apply this.
					</p>
				</Show>
				<Show when={user() && !offline()}>
					<CuriusNotice />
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
					fallback={
						<p class="px-4 py-6 text-[13px] text-muted-foreground">Loading…</p>
					}
					when={auth.latest && page.state === "ready"}
				>
					<Choose>
						<Match when={!user() && !offline()}>
							<section class="px-4 py-6 text-center">
								<p class="mb-4 text-sm text-muted-foreground">
									Sign in to save pages and highlight as you read.
								</p>
								<Button onClick={() => openTab(`${WEB_URL}/login`)}>
									Sign in
								</Button>
							</section>
						</Match>
						<Match when={!page()}>
							<section class="px-4 py-6">
								<p class="text-sm font-medium">Gloss works on web pages</p>
								<p class="mt-1 text-[13px] text-muted-foreground">
									Open an article to save it or highlight it.
								</p>
							</section>
						</Match>
						<Match when={page()}>
							{(current) => (
								<>
									{/* Offline we can't tell whether the page is saved, and
									    where Gloss is off it doesn't ask. */}
									<Show when={!offline() && current().enabled}>
										<SavePanel
											domain={current().domain}
											metadata={current().metadata}
										/>
									</Show>
									<Show when={current().scriptable}>
										<PageHighlights
											enabled={current().enabled}
											tabId={current().tabId}
										/>
									</Show>
								</>
							)}
						</Match>
					</Choose>
				</Show>

				<footer class="border-t border-border">
					<div class="flex items-center justify-between px-4 py-3">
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
						<Settings currentDomain={page()?.domain ?? null} user={user()} />
					</Show>
				</footer>
			</main>
		</div>
	);
}
