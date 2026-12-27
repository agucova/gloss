/** @jsxImportSource react */
import { useMemo } from "react";

import type { HomeData, HomeHost } from "../types";

import { groupByPage } from "../utils/group-by-page";
import { PageEntry } from "./page-entry";
import { Section } from "./section";

/** Enough to browse without turning the page into a feed. */
const MAX_PAGES = 12;

const LINK =
	"font-medium text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground";

function EmptyStream({ data, host }: { data: HomeData; host: HomeHost }) {
	if (data.hasFriends) {
		return (
			<p className="max-w-[48ch] text-body text-pretty text-muted-foreground">
				Your friends haven't shared anything yet. What they highlight and save
				will collect here.
			</p>
		);
	}
	return (
		<div className="max-w-[48ch] space-y-4 text-body text-pretty text-muted-foreground">
			<p>
				This is where you'll see what friends highlight and save as they read.{" "}
				<a className={LINK} href={`${host.webUrl}/friends`}>
					Find people you know
				</a>{" "}
				to get started.
			</p>
			{!data.curiusConnected && (
				<p>
					Have a Curius library?{" "}
					<a className={LINK} href={`${host.webUrl}/connect/curius`}>
						Connect it any time
					</a>
					.
				</p>
			)}
		</div>
	);
}

export function Stream({ data, host }: { data: HomeData; host: HomeHost }) {
	const pages = useMemo(
		() => groupByPage(data.stream).slice(0, MAX_PAGES),
		[data.stream]
	);
	return (
		<Section title="From friends">
			{pages.length === 0 ? (
				<EmptyStream data={data} host={host} />
			) : (
				<div className="space-y-10">
					{pages.map((group) => (
						<PageEntry group={group} host={host} key={group.key} />
					))}
				</div>
			)}
		</Section>
	);
}
