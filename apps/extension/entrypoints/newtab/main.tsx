/** @jsxImportSource react */
import { ConvexProviderWithAuth, ConvexReactClient } from "convex/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { CONVEX_URL } from "../../utils/env";
import App from "./app";
import { SessionProvider, useExtensionAuth } from "./session";
import { applyCachedTheme } from "./theme";
import "@gloss/fonts/fonts.css";

import "./style.css";

// Before the first render, so a dark new tab never flashes white.
applyCachedTheme();

const convex = new ConvexReactClient(CONVEX_URL);

const rootElement = document.getElementById("root");
if (rootElement) {
	createRoot(rootElement).render(
		<StrictMode>
			<SessionProvider>
				<ConvexProviderWithAuth client={convex} useAuth={useExtensionAuth}>
					<App />
				</ConvexProviderWithAuth>
			</SessionProvider>
		</StrictMode>
	);
}
