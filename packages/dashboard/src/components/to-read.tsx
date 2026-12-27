/** @jsxImportSource react */
import { Check } from "lucide-react";

import type { HomeActions } from "../hooks/use-home-actions";
import type { HomeHost, SavedPage } from "../types";

import { listNames } from "../utils/group-by-page";
import { getDomain, safeHref, titleFromUrl } from "../utils/page-url";
import { Section } from "./section";

interface ToReadProps {
	pages: readonly SavedPage[];
	total: number;
	host: HomeHost;
	actions: HomeActions | undefined;
}

export function ToRead({ pages, total, host, actions }: ToReadProps) {
	return (
		<Section title="To read">
			{pages.length === 0 ? (
				<p className="text-sm text-pretty text-soft">
					Pages you save to read later wait here.
				</p>
			) : (
				<ul className="space-y-4">
					{pages.map((page) => {
						const title = page.title || titleFromUrl(page.url);
						const friends = page.friends ?? [];
						return (
							<li className="group/page flex items-start gap-2" key={page._id}>
								<div className="min-w-0 flex-1">
									<a
										className="line-clamp-3 text-body/[1.35] decoration-1 underline-offset-3 hover:underline"
										href={safeHref(page.url)}
										rel="noopener noreferrer"
										target={host.pageTarget}
									>
										{title}
									</a>
									<p className="g-details mt-0.5">
										{getDomain(page.url)}
										{friends.length > 0 &&
											`, ${listNames(friends.map(({ name }) => name))} marked it`}
									</p>
								</div>
								{actions && (
									<button
										aria-label={`Mark ${title} as read`}
										className="g-icon-button -mt-1.5 size-8 pointer-coarse:-mt-3 pointer-coarse:size-11 pointer-fine:opacity-0 pointer-fine:group-hover/page:opacity-100 pointer-fine:focus-visible:opacity-100"
										onClick={() => actions.markRead(page)}
										title="Mark as read"
										type="button"
									>
										<Check aria-hidden="true" className="size-4" />
									</button>
								)}
							</li>
						);
					})}
				</ul>
			)}
			{total > pages.length && (
				<a
					className="mt-3 inline-flex min-h-6 items-center text-sm underline underline-offset-3 hover:decoration-2 pointer-coarse:min-h-11"
					href={`${host.webUrl}/read-later`}
				>
					All {total}
				</a>
			)}
		</Section>
	);
}
