import { HighlightManager } from "@gloss/anchoring";

import type { TabMessageResponse } from "../utils/messages";

import { onAuthChange } from "../utils/auth-state";
import { WEB_URL } from "../utils/env";
import { onSettingsChange } from "../utils/settings-cache";
import {
	disableSite,
	loadIndicatorCorner,
	saveIndicatorCorner,
} from "./domain-settings";
import { ensureFontLoaded } from "./font";
import { getAnchor } from "./geometry";
import highlightCss from "./highlight-styles.css?inline";
import { type MountedUi, mountUi } from "./mount";
import { arrangePeople } from "./people";
import { hasSelection, readSelection } from "./selection";
import { pageKey, PageSession } from "./session";
import {
	incomplete,
	panel,
	setByKeyboard,
	setCorner,
	setListOpen,
	setPanel,
	setPlacements,
	setSelection,
	setToast,
	setViewport,
} from "./store";

/** Clicks on these belong to the page, even where they are highlighted. */
const INTERACTIVE =
	"a[href], button, input, select, textarea, label, summary, video, audio, [role=button], [role=link], [contenteditable]";

const MODIFIERS = new Set(["Alt", "Control", "Meta", "Shift"]);

const SELECTION_DELAY_MS = 10;
const KEYBOARD_SELECTION_DELAY_MS = 300;
const NAVIGATION_POLL_MS = 500;

/** Connects a page's events to its highlights and their UI. */
export class PageController {
	private readonly teardown = new AbortController();
	private readonly manager: HighlightManager;
	private readonly session: PageSession;
	private readonly ui: MountedUi;

	private viewportFrame: number | null = null;
	private hoverFrame: number | null = null;
	private selectionTimer: ReturnType<typeof setTimeout> | null = null;
	private pointerDown = false;
	/** Open shadow roots around the last place the pointer was released. */
	private selectionRoots: ShadowRoot[] = [];
	private currentPage = pageKey(location.href);

	constructor() {
		const signIn = () =>
			void browser.runtime.sendMessage({
				type: "OPEN_TAB",
				url: new URL("/login", WEB_URL).href,
			});

		this.manager = new HighlightManager({
			onChange: () => {
				this.ui.ensureAttached();
				arrangePeople(this.manager);
				setPlacements((version) => version + 1);
			},
			onShadowRoot: styleShadowRoot,
		});
		this.session = new PageSession({
			manager: this.manager,
			signIn,
			onLoaded: () => this.ui.host.setAttribute("data-ready", ""),
		});
		this.ui = mountUi({
			manager: this.manager,
			session: this.session,
			onOpenHighlight: (id) => this.reveal(id),
			onSignIn: signIn,
			onMoveIndicator: (corner) => {
				setCorner(corner);
				void saveIndicatorCorner(corner);
			},
			onDisableSite: () => void disableSite(),
		});

		ensureFontLoaded();
		void loadIndicatorCorner().then(setCorner);
		this.listen(this.teardown.signal);
		this.manager.observe();
		void this.session.start();
	}

	/** Remove every trace of Gloss from the page. */
	stop(): void {
		this.teardown.abort();
		if (this.selectionTimer !== null) clearTimeout(this.selectionTimer);
		this.session.stop();
		this.manager.destroy();
		setToast(null);
		this.ui.dispose();
	}

	describe(): TabMessageResponse<"GET_PAGE_HIGHLIGHTS"> {
		return {
			highlights: this.session.describePage(),
			incomplete: incomplete(),
		};
	}

	/** Scroll to a highlight and open it. */
	reveal(id: string): boolean {
		const element = this.manager.get(id)?.range.startContainer.parentElement;
		if (!element) return false;
		let section = element.closest("details");
		while (section) {
			section.open = true;
			section = section.parentElement?.closest("details") ?? null;
		}
		const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
		element.scrollIntoView({
			block: "center",
			behavior: calm ? "auto" : "smooth",
		});
		setPanel({ highlightId: id, line: 0, focusInput: false });
		return true;
	}

	private listen(signal: AbortSignal): void {
		const passive = { capture: true, passive: true, signal };

		window.addEventListener("scroll", () => this.viewportChanged(), passive);
		window.addEventListener("resize", () => this.viewportChanged(), passive);
		// Headers that slide in and menus that open move things without either.
		for (const type of ["transitionend", "animationend"]) {
			window.addEventListener(
				type,
				(event) => {
					if (!this.isOurs(event)) this.viewportChanged();
				},
				passive
			);
		}
		const resizes = new ResizeObserver(() => this.viewportChanged());
		resizes.observe(document.documentElement);
		signal.addEventListener("abort", () => resizes.disconnect());

		window.addEventListener("pointerdown", (e) => this.press(e), passive);
		window.addEventListener(
			"keydown",
			({ key }) => {
				// Held while clicking, these say nothing about how someone reads.
				if (!MODIFIERS.has(key)) setByKeyboard(true);
			},
			passive
		);
		window.addEventListener("pointerup", (e) => this.release(e), passive);
		window.addEventListener(
			"pointercancel",
			() => {
				this.pointerDown = false;
			},
			passive
		);
		window.addEventListener("pointermove", (e) => this.hover(e), passive);
		window.addEventListener("click", (e) => this.click(e), passive);
		document.addEventListener(
			"selectionchange",
			() => this.selectionChanged(),
			passive
		);
		window.addEventListener(
			"keydown",
			(event) => {
				if (event.key !== "Escape" || this.isOurs(event)) return;
				setSelection(null);
				setPanel(null);
				setListOpen(false);
			},
			passive
		);

		// The Navigation API reports route changes as they commit. Polling
		// covers browsers without it; comparing keys makes a repeat harmless.
		const { navigation } = window as { navigation?: EventTarget };
		navigation?.addEventListener("navigatesuccess", () => this.navigated(), {
			signal,
		});
		const poll = setInterval(() => this.navigated(), NAVIGATION_POLL_MS);
		signal.addEventListener("abort", () => clearInterval(poll));

		window.addEventListener("online", () => void this.session.reconnected(), {
			signal,
		});
		document.addEventListener(
			"visibilitychange",
			() => {
				if (document.visibilityState === "visible") void this.session.revisit();
			},
			{ signal }
		);
		signal.addEventListener(
			"abort",
			onAuthChange(() => void this.session.accountChanged())
		);
		signal.addEventListener(
			"abort",
			onSettingsChange((next) => void this.session.settingsChanged(next))
		);
	}

	private isOurs(event: Event): boolean {
		return event.composedPath().includes(this.ui.host);
	}

	private viewportChanged(): void {
		if (this.viewportFrame !== null) return;
		this.viewportFrame = requestAnimationFrame(() => {
			this.viewportFrame = null;
			setViewport((version) => version + 1);
		});
	}

	// ─── Selecting ───────────────────────────────────────

	private press(event: PointerEvent): void {
		setByKeyboard(false);
		if (this.isOurs(event)) return;
		this.pointerDown = true;
		setSelection(null);
	}

	private release(event: PointerEvent): void {
		this.pointerDown = false;
		if (this.isOurs(event)) return;
		this.selectionRoots = event
			.composedPath()
			.filter((target) => target instanceof ShadowRoot);
		this.scheduleSelection(SELECTION_DELAY_MS);
	}

	private selectionChanged(): void {
		// While dragging, wait for the pointer to be released.
		if (this.pointerDown) return;
		if (hasSelection(this.selectionRoots)) {
			this.scheduleSelection(KEYBOARD_SELECTION_DELAY_MS);
		} else {
			setSelection(null);
		}
	}

	private scheduleSelection(delay: number): void {
		if (this.selectionTimer !== null) clearTimeout(this.selectionTimer);
		this.selectionTimer = setTimeout(() => {
			this.selectionTimer = null;
			// Text selected in our own panel is not the page's.
			if (document.activeElement === this.ui.host) return;
			setSelection(readSelection(this.selectionRoots));
		}, delay);
	}

	// ─── Pointing at highlights ──────────────────────────

	private hover(event: PointerEvent): void {
		// Margin notes and the list set the emphasis themselves.
		if (this.hoverFrame !== null || this.isOurs(event)) return;
		const [target] = event.composedPath();
		this.hoverFrame = requestAnimationFrame(() => {
			this.hoverFrame = null;
			const hit =
				event.buttons === 0 && target instanceof Node
					? this.manager.hitTest(event.clientX, event.clientY, target)
					: null;
			this.manager.setEmphasis("hover", hit?.highlight.id ?? null);
		});
	}

	private click(event: MouseEvent): void {
		if (event.button !== 0 || this.isOurs(event)) return;
		const [target] = event.composedPath();
		const isPages =
			!(target instanceof Element) ||
			(target.closest(INTERACTIVE) !== null && !event.altKey) ||
			hasSelection(this.selectionRoots);
		const hit = isPages
			? null
			: this.manager.hitTest(event.clientX, event.clientY, target);
		if (hit) {
			const { id } = hit.highlight;
			const anchor = getAnchor(this.manager, id, { nearY: event.clientY });
			setPanel({
				highlightId: id,
				line: anchor?.lineIndex ?? 0,
				focusInput: false,
			});
			return;
		}
		// Drafts are kept, so closing never loses what was typed.
		if (panel()) setPanel(null);
		setListOpen(false);
	}

	private navigated(): void {
		const next = pageKey(location.href);
		if (next === this.currentPage) return;
		this.currentPage = next;
		this.ui.host.removeAttribute("data-ready");
		void this.session.navigate();
	}
}

const styledShadowRoots = new WeakSet<ShadowRoot>();

/** Firefox does not apply the document's `::highlight` rules in shadow trees. */
function styleShadowRoot(root: ShadowRoot): void {
	if (styledShadowRoots.has(root)) return;
	styledShadowRoots.add(root);
	try {
		const sheet = new CSSStyleSheet();
		sheet.replaceSync(highlightCss);
		root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
	} catch {
		// Browsers that inherit the rules paint the text regardless.
	}
}
