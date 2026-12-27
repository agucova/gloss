/** @jsxImportSource react */
import { type ReactNode, useMemo, useState } from "react";

import type { HomeData, HomeHost } from "../types";

import { passageHref, titleFromUrl } from "../utils/page-url";
import { rankPages } from "../utils/rank-pages";
import { HighlightedText } from "./highlighted-text";
import { PageEntry } from "./page-entry";

/** With this few pages from friends, there's room for the reader's own. */
const FEW = 2;

function Quiet({
	title,
	action,
	children,
}: {
	title: string;
	action?: { label: string; href: string };
	children: ReactNode;
}) {
	return (
		<div className="mb-[34px]">
			<h1 className="max-w-[22em] text-[29px]/[1.14] text-balance min-[761px]:text-[32px]/[1.14]">
				{title}
			</h1>
			<p className="mt-3 max-w-[56ch] text-pretty text-soft">{children}</p>
			{action && (
				<a className="g-button g-button-main mt-5" href={action.href}>
					{action.label}
				</a>
			)}
		</div>
	);
}

/** Said when friends have nothing to show at all. */
function NoPages({ data, host }: { data: HomeData; host: HomeHost }) {
	if (data.hasFriends) {
		return (
			<Quiet title="Nothing from your friends yet">
				What they highlight and save shows up here, starting with the page most
				of them marked.
			</Quiet>
		);
	}
	return (
		<Quiet
			action={{ label: "Find people you know", href: `${host.webUrl}/friends` }}
			title="Gloss is better with friends"
		>
			See what they highlight as they read, here and on the pages themselves.
			{!data.curius.connected && (
				<>
					{" "}
					If you use Curius, you can{" "}
					<a className="g-text-button" href={`${host.webUrl}/connect/curius`}>
						bring your library and the people you follow
					</a>
					.
				</>
			)}
		</Quiet>
	);
}

function OwnHighlights({ data, host }: { data: HomeData; host: HomeHost }) {
	return (
		<section className="mt-6 border-t border-rule pt-6">
			<h2 className="g-label mb-4">Your latest highlights</h2>
			{data.highlights.length === 0 ? (
				<p className="max-w-[56ch] text-pretty text-soft">
					Select a passage on any page and choose Highlight. It will be here
					when you want it back.
				</p>
			) : (
				<>
					<ul className="space-y-6">
						{data.highlights.map((highlight) => (
							<li className="max-w-[68ch] wrap-anywhere" key={highlight._id}>
								<a
									className="group/own block"
									href={passageHref(highlight.url, highlight.text)}
									rel="noopener noreferrer"
									target={host.pageTarget}
								>
									<HighlightedText
										className="g-passage line-clamp-4"
										text={highlight.text}
									/>
									<span className="g-details mt-1.5 block truncate group-hover/own:underline">
										{highlight.title || titleFromUrl(highlight.url)}
									</span>
								</a>
							</li>
						))}
					</ul>
					<a
						className="mt-4 inline-flex min-h-6 items-center text-sm underline underline-offset-3 hover:decoration-2 pointer-coarse:min-h-11"
						href={`${host.webUrl}/library`}
					>
						Your library
					</a>
				</>
			)}
		</section>
	);
}

/** The homepage's main column: what friends marked, best first. */
export function FriendsPages({
	data,
	host,
}: {
	data: HomeData;
	host: HomeHost;
}) {
	const [now] = useState(Date.now);
	const { lead, recent, earlier } = useMemo(
		() => rankPages(data.pages, now),
		[data.pages, now]
	);
	const isQuiet = !lead && recent.length === 0;
	const count = recent.length + earlier.length + (lead ? 1 : 0);

	return (
		<div className="min-w-0">
			{count === 0 && <NoPages data={data} host={host} />}
			{!isQuiet && (
				<section>
					<h1 className="g-label mb-3">New from friends</h1>
					{lead && <PageEntry host={host} isLead page={lead} />}
					{recent.map((page) => (
						<PageEntry host={host} key={page.key} page={page} />
					))}
				</section>
			)}
			{earlier.length > 0 && (
				<section className={isQuiet ? undefined : "border-t border-rule pt-6"}>
					{isQuiet ? (
						<>
							<h1 className="g-label">From friends</h1>
							<p className="mt-1 mb-6 text-soft">
								Nothing new this week. This is what they marked before.
							</p>
						</>
					) : (
						<h2 className="g-label mb-3">Earlier</h2>
					)}
					{earlier.map((page) => (
						<PageEntry host={host} key={page.key} page={page} />
					))}
				</section>
			)}
			{count > 0 && !data.hasFriends && (
				<p className="border-t border-rule py-6 text-pretty text-soft">
					This comes from people you follow on Curius.{" "}
					<a className="g-text-button" href={`${host.webUrl}/friends`}>
						See who is on Gloss
					</a>
				</p>
			)}
			{count <= FEW && <OwnHighlights data={data} host={host} />}
		</div>
	);
}
