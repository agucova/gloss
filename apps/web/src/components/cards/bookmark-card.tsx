import type { ReactNode } from "react";

import { Bookmark, Clock, Star } from "lucide-react";
import { useState } from "react";

import type { CuriusFields, Saved } from "./utils";

import {
	formatRelativeTime,
	getDomain,
	isStillOnCurius,
	savedTime,
} from "./utils";

export interface BookmarkTag {
	_id: string;
	name: string;
	color?: string | null;
	isSystem: boolean;
}

export interface BookmarkCardProps {
	bookmark: Saved &
		CuriusFields & {
			url: string;
			title?: string | null;
			description?: string | null;
			favicon?: string | null;
			tags?: BookmarkTag[];
		};
	/** Controls shown beside the link, for bookmarks the viewer owns. */
	actions?: ReactNode;
}

export function BookmarkCard({ bookmark, actions }: BookmarkCardProps) {
	const domain = getDomain(bookmark.url);
	const tags = bookmark.tags ?? [];

	return (
		<article className="group flex items-start gap-2 rounded-md px-4 py-3 transition-colors focus-within:bg-muted/50 hover:bg-muted/50">
			<a
				className="flex min-w-0 flex-1 items-start gap-3 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
				href={bookmark.url}
				rel="noopener noreferrer"
				target="_blank"
			>
				<Favicon key={bookmark.favicon} src={bookmark.favicon} />
				<div className="min-w-0 flex-1">
					<h3 className="truncate text-sm font-medium text-foreground">
						{bookmark.title || domain}
					</h3>
					{bookmark.description && (
						<p className="mt-0.5 line-clamp-1 text-sm text-muted-foreground">
							{bookmark.description}
						</p>
					)}
					<div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
						<span className="min-w-0 truncate">{domain}</span>
						<span aria-hidden="true">·</span>
						<span>{formatRelativeTime(savedTime(bookmark))}</span>
						{/* Imports were always there, so only their menu says it. */}
						{bookmark.importSource !== "curius" &&
							isStillOnCurius(bookmark) && (
								<>
									<span aria-hidden="true">·</span>
									<span className="shrink-0">Still on Curius</span>
								</>
							)}
						{tags.map((tag) => (
							<TagIndicator key={tag._id} tag={tag} />
						))}
					</div>
				</div>
			</a>
			{actions}
		</article>
	);
}

function Favicon({ src }: { src?: string | null }) {
	const [failed, setFailed] = useState(false);
	if (!src || failed) {
		return (
			<Bookmark className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground/40" />
		);
	}
	return (
		<img
			alt=""
			className="mt-0.5 h-4 w-4 shrink-0 rounded-sm"
			height={16}
			loading="lazy"
			onError={() => setFailed(true)}
			referrerPolicy="no-referrer"
			src={src}
			width={16}
		/>
	);
}

function TagIndicator({ tag }: { tag: BookmarkTag }) {
	const color = tag.color ?? "currentColor";
	if (tag.name === "favorites") {
		return (
			<Star
				aria-label="Favorite"
				className="h-3 w-3"
				fill={color}
				style={{ color }}
			/>
		);
	}
	if (tag.name === "to-read") {
		return (
			<Clock aria-label="Read later" className="h-3 w-3" style={{ color }} />
		);
	}
	return (
		<span className="flex items-center gap-1">
			<span
				aria-hidden="true"
				className="h-1.5 w-1.5 shrink-0 rounded-full"
				style={{ backgroundColor: color }}
			/>
			<span className="max-w-32 truncate">{tag.name}</span>
		</span>
	);
}
