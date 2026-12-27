/** @jsxImportSource react */
import { X } from "lucide-react";

import type { HomeHost } from "../types";
import type { CuriusStatus } from "../utils/notice";

import { useCuriusNotice } from "../hooks/use-curius-notice";

interface CuriusNoticeProps {
	status: CuriusStatus;
	host: HomeHost;
	/** Whether an answer can reach the server. */
	live: boolean;
}

/** What to know about Curius right now, above everything on the page. */
export function CuriusNotice({ status, host, live }: CuriusNoticeProps) {
	const { notice, dismiss, answer } = useCuriusNotice(status);
	if (!notice) return null;
	const { asksToSend, dismissKey, link, text } = notice;
	const isInApp = link?.href.startsWith("/");
	const button = "g-text-button min-h-6 pointer-coarse:min-h-11";

	return (
		<div className="g-notice mb-5 flex items-center gap-2 max-[920px]:mb-[26px]">
			<output className="flex-1 text-pretty">
				{text}
				{link && (
					<>
						{" "}
						<a
							className="font-medium underline underline-offset-3 hover:decoration-2"
							href={isInApp ? `${host.webUrl}${link.href}` : link.href}
							rel="noopener noreferrer"
							target={isInApp ? undefined : host.pageTarget}
						>
							{link.label}
						</a>
					</>
				)}
			</output>
			{asksToSend && (
				<span className="flex shrink-0 gap-4">
					<button
						className={button}
						disabled={!live}
						onClick={() => void answer(true)}
						type="button"
					>
						Turn on
					</button>
					<button
						className={button}
						disabled={!live}
						onClick={() => void answer(false)}
						type="button"
					>
						No thanks
					</button>
				</span>
			)}
			{dismissKey && (
				<button
					aria-label="Dismiss"
					className="g-icon-button -my-1.5 -mr-2 size-8 pointer-coarse:size-11"
					onClick={dismiss}
					type="button"
				>
					<X aria-hidden="true" className="size-4" />
				</button>
			)}
		</div>
	);
}
