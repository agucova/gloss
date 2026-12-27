/**
 * A server-rendered React page that hydrates its whole document, the case
 * where DOM inserted by an extension does the most damage. The spec bundles
 * this file and calls `hydrate()` once highlights are on the page.
 */

import { useState } from "react";
import { hydrateRoot } from "react-dom/client";

const PARAGRAPHS = [
	"Reading is slow so that thinking can keep up with it.",
	"A margin is where a reader answers back.",
	"The second reading is where most of the work happens.",
];

export function App({ script }: { script: string }) {
	const [version, setVersion] = useState(0);
	const [count, setCount] = useState(0);
	return (
		<html lang="en">
			<head>
				<title>React article</title>
			</head>
			<body>
				<button
					type="button"
					id="remount"
					onClick={() => setVersion(version + 1)}
				>
					Remount article
				</button>
				<button type="button" id="update" onClick={() => setCount(count + 1)}>
					Update {count}
				</button>
				<main key={version}>
					{PARAGRAPHS.map((text) => (
						<p key={text}>{text}</p>
					))}
					<p>
						This line counts to <b>{count}</b> as you read it.
					</p>
				</main>
				{/* oxlint-disable-next-line react/no-danger -- the page's own bundle */}
				<script
					suppressHydrationWarning
					dangerouslySetInnerHTML={{ __html: script }}
				/>
			</body>
		</html>
	);
}

if (typeof document !== "undefined") {
	const errors: string[] = [];
	Object.assign(window, {
		reactErrors: errors,
		hydrate: () =>
			hydrateRoot(document, <App script="" />, {
				onRecoverableError: (error) => errors.push(String(error)),
			}),
	});
	window.addEventListener("error", (event) => errors.push(event.message));
}
