/** @jsxImportSource react */
import { X } from "lucide-react";

import type { HomeHost } from "../types";
import type { Notice } from "../utils/notice";

import { useCuriusNotice } from "../hooks/use-curius-notice";

interface NoticeLineProps {
	host: HomeHost;
	live: boolean;
	offline: boolean;
	hasContent: boolean;
}

/**
 * The single line between search and content. Its space is always there, so a
 * notice arriving late never moves what someone is reading.
 */
export function NoticeLine({
	host,
	live,
	offline,
	hasContent,
}: NoticeLineProps) {
	const { notice: curius, dismiss, answer } = useCuriusNotice(live);
	const notice: Notice | undefined = offline
		? {
				text: hasContent
					? "You're offline. This is how things were last time."
					: "You're offline. Gloss will load when you reconnect.",
			}
		: curius;
	const href = notice?.link?.href;

	return (
		<div className="flex min-h-16 items-center gap-1 py-2 text-meta text-muted-foreground">
			<output className="text-pretty">
				{notice?.text}
				{notice?.link && href && (
					<>
						{" "}
						<a
							className="text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground"
							href={href.startsWith("/") ? `${host.webUrl}${href}` : href}
							rel="noopener noreferrer"
							target={href.startsWith("/") ? undefined : host.pageTarget}
						>
							{notice.link.label}
						</a>
					</>
				)}
			</output>
			{notice?.asksToSend && (
				<span className="flex shrink-0 gap-1">
					<button
						className="h-8 cursor-pointer rounded-md px-2 font-medium text-foreground hover:bg-muted"
						onClick={() => void answer(true)}
						type="button"
					>
						Turn on
					</button>
					<button
						className="h-8 cursor-pointer rounded-md px-2 hover:bg-muted hover:text-foreground"
						onClick={() => void answer(false)}
						type="button"
					>
						No thanks
					</button>
				</span>
			)}
			{notice?.dismissKey && (
				<button
					aria-label="Dismiss"
					className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md hover:bg-muted hover:text-foreground"
					onClick={dismiss}
					type="button"
				>
					<X className="size-3.5" />
				</button>
			)}
		</div>
	);
}
