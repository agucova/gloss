/**
 * Puts the in-page UI on the page, isolated from it in both directions.
 */

import { type HighlightManager, IGNORE_ATTRIBUTE } from "@gloss/anchoring";
import { createEffect } from "solid-js";
import { render } from "solid-js/web";

import type { IndicatorCorner } from "./domain-settings";
import type { PageSession } from "./session";

import { initThemeFor } from "../utils/theme";
import { CommentPanel } from "./comment-panel";
import contentCss from "./content.css?inline";
import { HighlightList } from "./highlight-list";
import { allowTemplates } from "./html-templates";
import { Indicator } from "./indicator";
import { Markers } from "./markers";
import { arrangePeople } from "./people";
import { SelectionPopover } from "./selection-popover";
import { byKeyboard, comments, currentUserId } from "./store";
import { ToastRegion } from "./toast";

const HOST_STYLE = {
	all: "initial",
	display: "block",
	position: "fixed",
	top: "0",
	left: "0",
	width: "0",
	height: "0",
	"z-index": "2147483647",
};

export interface MountedUi {
	host: HTMLElement;
	/** Put the host back if the page removed it. */
	ensureAttached: () => void;
	dispose: () => void;
}

export function mountUi(options: {
	manager: HighlightManager;
	session: PageSession;
	onOpenHighlight: (id: string) => void;
	onSignIn: () => void;
	onMoveIndicator: (corner: IndicatorCorner) => void;
	onDisableSite: () => void;
}): MountedUi {
	const { manager, session } = options;
	const host = document.createElement("div");
	host.id = "gloss-root";
	host.setAttribute(IGNORE_ATTRIBUTE, "");
	// `!important` so that a page's own `div { … !important }` cannot apply.
	for (const [property, value] of Object.entries(HOST_STYLE)) {
		host.style.setProperty(property, value, "important");
	}

	const shadow = host.attachShadow({ mode: "open" });
	const style = document.createElement("style");
	style.textContent = contentCss;
	const container = document.createElement("div");
	container.id = "gloss-container";
	shadow.append(style, container);

	// Typing a note must not trigger the page's single-key shortcuts. The page
	// sees the host as the target, so it cannot tell that a field has focus.
	for (const type of ["keydown", "keypress", "keyup"]) {
		shadow.addEventListener(type, (event) => event.stopPropagation());
	}

	// Outside <body>, which frameworks may hydrate or replace wholesale.
	const ensureAttached = () => {
		if (!host.isConnected) document.documentElement.append(host);
	};
	ensureAttached();

	const theme = initThemeFor(container);
	const Ui = () => {
		// People who only commented have colors too.
		createEffect(() => {
			comments();
			currentUserId();
			arrangePeople(manager);
		});
		// Decides whether focus is drawn: a mouse needs no help to see it.
		createEffect(() =>
			container.toggleAttribute("data-keyboard", byKeyboard())
		);
		return (
			<>
				<Markers manager={manager} />
				<Indicator
					manager={manager}
					onMove={options.onMoveIndicator}
					onDisableSite={options.onDisableSite}
				/>
				<SelectionPopover
					onHighlight={(page, how) => void session.create(page, how)}
				/>
				<CommentPanel
					manager={manager}
					session={session}
					onSignIn={options.onSignIn}
				/>
				<ToastRegion />
				<HighlightList
					manager={manager}
					onOpen={options.onOpenHighlight}
					onShowNotes={(visible) => session.toggleNotes(visible)}
				/>
			</>
		);
	};
	allowTemplates();
	const disposeUi = render(() => <Ui />, container);

	return {
		host,
		ensureAttached,
		dispose: () => {
			void theme.then((disposeTheme) => disposeTheme());
			disposeUi();
			host.remove();
		},
	};
}
