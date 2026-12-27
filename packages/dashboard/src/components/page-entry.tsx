/** @jsxImportSource react */
import type { HomeHost, Person } from "../types";
import type { PageGroup } from "../utils/group-by-page";

import { listNames } from "../utils/group-by-page";
import { passageHref, safeHref } from "../utils/page-url";
import { distinctHues } from "../utils/person-tint";
import { formatRelativeTime } from "../utils/relative-time";
import { HighlightedText } from "./highlighted-text";

const MAX_PASSAGES = 3;

interface PageEntryProps {
	group: PageGroup;
	host: HomeHost;
}

function PersonName({
	host,
	person,
}: {
	host: HomeHost;
	person: Person | null;
}) {
	if (!person) return <span>Someone</span>;
	if (!person.username) return <span>{person.name}</span>;
	return (
		<a
			className="underline-offset-4 hover:text-foreground hover:underline"
			href={`${host.webUrl}/u/${person.username}`}
		>
			{person.name}
		</a>
	);
}

/** One page friends found worth keeping, with the passages they marked. */
export function PageEntry({ group, host }: PageEntryProps) {
	const passages = group.highlights.slice(0, MAX_PASSAGES);
	const hidden = group.highlights.length - passages.length;
	const authors = new Set(group.highlights.map((h) => h.user?._id));
	const hues = distinctHues([...authors]);
	const soleAuthor = authors.size === 1 ? group.highlights[0]?.user : undefined;

	return (
		<article>
			<h3 className="text-body leading-snug font-medium text-balance text-foreground">
				<a
					className="underline-offset-4 hover:underline"
					href={safeHref(group.url)}
					rel="noopener noreferrer"
					target={host.pageTarget}
				>
					{group.title}
				</a>
			</h3>

			{passages.length > 0 && (
				<ul className="mt-3 space-y-3.5">
					{passages.map((passage) => (
						<li key={passage.id}>
							<a
								className="group/passage block"
								href={passageHref(group.url, passage.text)}
								rel="noopener noreferrer"
								target={host.pageTarget}
							>
								<HighlightedText
									className="line-clamp-5 text-reading"
									hue={hues.get(passage.user?._id)}
									text={passage.text}
								/>
							</a>
							{authors.size > 1 && (
								<p className="mt-1.5 text-meta text-muted-foreground">
									<PersonName host={host} person={passage.user} />
								</p>
							)}
						</li>
					))}
				</ul>
			)}

			<p className="mt-2.5 flex flex-wrap items-baseline gap-x-1.5 text-meta text-muted-foreground">
				{soleAuthor !== undefined && (
					<>
						<PersonName host={host} person={soleAuthor} />
						<span aria-hidden="true">·</span>
					</>
				)}
				{group.savers.length > 0 && (
					<>
						<span>
							Saved by{" "}
							{group.savers.length === 1 ? (
								<PersonName host={host} person={group.savers[0] ?? null} />
							) : (
								listNames(group.savers.map((s) => s.name))
							)}
						</span>
						<span aria-hidden="true">·</span>
					</>
				)}
				{group.title !== group.domain && (
					<>
						<span>{group.domain}</span>
						<span aria-hidden="true">·</span>
					</>
				)}
				<time dateTime={new Date(group.time).toISOString()}>
					{formatRelativeTime(group.time)}
				</time>
				{hidden > 0 && (
					<>
						<span aria-hidden="true">·</span>
						<span>
							{hidden} more {hidden === 1 ? "passage" : "passages"}
						</span>
					</>
				)}
			</p>
		</article>
	);
}
