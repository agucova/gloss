import { render } from "solid-js/web";

import App from "./app";
import "@gloss/fonts/fonts.css";

import "./style.css";

const rootElement = document.getElementById("root");
if (rootElement) {
	render(() => <App />, rootElement);
}
