import { For, Show, createResource, createSignal } from "solid-js";

import {
	loadDisabledDomains,
	saveDisabledDomains,
} from "../../content-ui/domain-settings";
import { sendMessage } from "../../utils/messages";
import { applyTheme, getTheme, setTheme, type Theme } from "../../utils/theme";
import { CuriusSection } from "./curius-section";
import { Button, SectionTitle } from "./ui";

const THEMES: Array<{ value: Theme; label: string }> = [
	{ value: "light", label: "Light" },
	{ value: "dark", label: "Dark" },
	{ value: "system", label: "System" },
];

export function Settings(props: {
	user: string | null;
	currentDomain: string | null;
	fromPrivateWindow: boolean;
}) {
	const [signingOut, setSigningOut] = createSignal(false);

	async function signOut() {
		setSigningOut(true);
		await sendMessage({ type: "SIGN_OUT" });
		setSigningOut(false);
	}

	return (
		<div class="flex flex-col gap-5 px-4 pt-1 pb-4">
			<ThemePicker />
			<Show when={props.user}>
				<CuriusSection fromPrivateWindow={props.fromPrivateWindow} />
			</Show>
			<DisabledSites except={props.currentDomain} />
			<Show when={props.user}>
				<div class="flex items-center justify-between text-[13px]">
					<span class="truncate text-muted-foreground">
						Signed in as {props.user}
					</span>
					<Button disabled={signingOut()} onClick={signOut} variant="quiet">
						Sign out
					</Button>
				</div>
			</Show>
		</div>
	);
}

function ThemePicker() {
	const [theme, { mutate }] = createResource(getTheme);

	function choose(value: Theme) {
		mutate(value);
		applyTheme(value);
		void setTheme(value);
	}

	return (
		<fieldset>
			<legend class="g-label">Theme</legend>
			<div class="mt-2 grid grid-cols-3 gap-1 rounded-lg bg-secondary p-1">
				<For each={THEMES}>
					{({ value, label }) => (
						<label class="cursor-pointer rounded-md py-1 text-center text-[13px] text-muted-foreground has-checked:bg-background has-checked:text-foreground has-checked:shadow-sm has-focus-visible:ring-2 has-focus-visible:ring-ring">
							<input
								checked={theme() === value}
								class="sr-only"
								name="theme"
								onChange={() => choose(value)}
								type="radio"
							/>
							{label}
						</label>
					)}
				</For>
			</div>
		</fieldset>
	);
}

/** Other sites where Gloss is off. The current one has its own switch. */
function DisabledSites(props: { except: string | null }) {
	const [domains, { mutate }] = createResource(loadDisabledDomains);
	const others = () =>
		(domains() ?? []).filter((domain) => domain !== props.except);

	async function enable(domain: string) {
		const remaining = (await loadDisabledDomains()).filter((d) => d !== domain);
		mutate(remaining);
		await saveDisabledDomains(remaining);
	}

	return (
		<Show when={others().length > 0}>
			<div>
				<SectionTitle>Off on these sites</SectionTitle>
				<ul class="mt-1">
					<For each={others()}>
						{(domain) => (
							<li class="flex items-center justify-between py-1 text-[13px]">
								<span class="truncate">{domain}</span>
								<Button
									aria-label={`Turn on for ${domain}`}
									onClick={() => enable(domain)}
									variant="quiet"
								>
									Turn on
								</Button>
							</li>
						)}
					</For>
				</ul>
			</div>
		</Show>
	);
}
