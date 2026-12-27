import type { Id } from "@convex/_generated/dataModel";

import { Link } from "@tanstack/react-router";
import { Globe } from "lucide-react";
import { useMemo } from "react";
import Markdown from "react-markdown";

import {
	type Relationship,
	RelationshipActions,
} from "@/components/profile/relationship-actions";
import { Avatar } from "@/components/ui/avatar";
import { Button, buttonVariants } from "@/components/ui/button";

const WWW_REGEX = /^www\./;

function Github({ className }: { className?: string }) {
	return (
		<svg
			className={className}
			fill="currentColor"
			role="img"
			viewBox="0 0 24 24"
			xmlns="http://www.w3.org/2000/svg"
		>
			<title>GitHub</title>
			<path d="M12 .5a12 12 0 0 0-3.79 23.39c.6.11.82-.26.82-.58v-2.03c-3.34.73-4.04-1.42-4.04-1.42-.55-1.4-1.34-1.77-1.34-1.77-1.1-.75.08-.73.08-.73 1.2.09 1.84 1.24 1.84 1.24 1.08 1.85 2.83 1.32 3.52 1 .11-.78.42-1.32.76-1.62-2.67-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.13-.3-.54-1.52.1-3.17 0 0 1.01-.32 3.3 1.23a11.5 11.5 0 0 1 6.01 0c2.3-1.55 3.3-1.23 3.3-1.23.65 1.65.24 2.87.12 3.17.77.84 1.24 1.91 1.24 3.22 0 4.61-2.8 5.62-5.48 5.92.43.37.82 1.1.82 2.22v3.29c0 .32.22.7.83.58A12 12 0 0 0 12 .5Z" />
		</svg>
	);
}

function Twitter({ className }: { className?: string }) {
	return (
		<svg
			className={className}
			fill="currentColor"
			role="img"
			viewBox="0 0 24 24"
			xmlns="http://www.w3.org/2000/svg"
		>
			<title>X</title>
			<path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231 5.45-6.231Zm-1.161 17.52h1.833L7.084 4.126H5.117L17.083 19.77Z" />
		</svg>
	);
}

function BioLink({ href, children }: React.ComponentProps<"a">) {
	return (
		<a href={href} rel="noopener noreferrer nofollow" target="_blank">
			{children}
		</a>
	);
}

const MARKDOWN_COMPONENTS = { a: BioLink };

interface ProfileHeaderProps {
	profile: {
		_id: Id<"users">;
		name: string;
		username?: string | null;
		image?: string | null;
		bio?: string | null;
		website?: string | null;
		twitterHandle?: string | null;
		githubHandle?: string | null;
		highlightCount: number;
		bookmarkCount: number;
		friendCount: number;
		isOwnProfile: boolean;
		relationship: Relationship;
		friendshipId: Id<"friendships"> | null;
		canViewBookmarks: boolean;
	};
	isSignedIn: boolean;
	onEdit: () => void;
}

export function ProfileHeader({
	profile,
	isSignedIn,
	onEdit,
}: ProfileHeaderProps) {
	// Rows written before the server validated `website` may hold anything, so
	// derive the href and its label from one parse and render nothing unless
	// the value is a usable http(s) URL. A scheme and a hostname are
	// independent — `javascript://gloss.space/...` has hostname "gloss.space" —
	// so labelling by hostname without checking the scheme would put a
	// trustworthy name on an executable link.
	const websiteLink = useMemo(() => {
		if (!profile.website) return null;
		try {
			const parsed = new URL(profile.website);
			if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
				return null;
			}
			return {
				href: parsed.href,
				label: parsed.hostname.replace(WWW_REGEX, ""),
			};
		} catch {
			return null;
		}
	}, [profile.website]);

	return (
		<div className="space-y-5 md:sticky md:top-8 md:self-start">
			<div className="flex items-center gap-4 md:block">
				<Avatar image={profile.image} name={profile.name} size="lg" />
				<div className="min-w-0 md:mt-4">
					<h1 className="text-xl font-medium break-words text-foreground">
						{profile.name}
					</h1>
					{profile.username && (
						<p className="truncate text-sm text-muted-foreground">
							@{profile.username}
						</p>
					)}
				</div>
			</div>

			{profile.isOwnProfile ? (
				<Button onClick={onEdit} size="sm" variant="outline">
					Edit profile
				</Button>
			) : isSignedIn ? (
				<div className="space-y-2">
					{profile.relationship === "incoming" && (
						<p className="text-sm text-muted-foreground">
							Wants to be friends with you.
						</p>
					)}
					<RelationshipActions
						friendshipId={profile.friendshipId}
						name={profile.name}
						relationship={profile.relationship}
						userId={profile._id}
					/>
				</div>
			) : (
				<Link
					className={buttonVariants({ size: "sm" })}
					search={{ returnTo: `/u/${profile.username}` }}
					to="/login"
				>
					Sign in to add friend
				</Link>
			)}

			{profile.bio && (
				<div className="max-w-none text-sm leading-relaxed break-words text-muted-foreground [&_a]:text-foreground [&_a]:underline [&_a]:underline-offset-2 [&_p]:m-0 [&_p+p]:mt-2 [&_strong]:text-foreground">
					<Markdown
						allowedElements={["p", "strong", "em", "a", "br"]}
						components={MARKDOWN_COMPONENTS}
					>
						{profile.bio}
					</Markdown>
				</div>
			)}

			<div className="space-y-2 empty:hidden">
				{websiteLink && (
					<SocialLink
						href={websiteLink.href}
						icon={<Globe className="h-4 w-4" />}
						label={websiteLink.label}
					/>
				)}
				{profile.twitterHandle && (
					<SocialLink
						href={`https://x.com/${profile.twitterHandle}`}
						icon={<Twitter className="h-4 w-4" />}
						label={`@${profile.twitterHandle}`}
					/>
				)}
				{profile.githubHandle && (
					<SocialLink
						href={`https://github.com/${profile.githubHandle}`}
						icon={<Github className="h-4 w-4" />}
						label={profile.githubHandle}
					/>
				)}
			</div>

			<dl className="flex gap-6 border-t border-border pt-4">
				<Stat label="highlights" value={profile.highlightCount} />
				{profile.canViewBookmarks && (
					<Stat label="bookmarks" value={profile.bookmarkCount} />
				)}
				<Stat label="friends" value={profile.friendCount} />
			</dl>
		</div>
	);
}

interface SocialLinkProps {
	href: string;
	icon: React.ReactNode;
	label: string;
}

function SocialLink({ href, icon, label }: SocialLinkProps) {
	return (
		<a
			className="flex items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
			href={href}
			rel="noopener noreferrer"
			target="_blank"
		>
			{icon}
			<span>{label}</span>
		</a>
	);
}

interface StatProps {
	value: number;
	label: string;
}

function Stat({ value, label }: StatProps) {
	return (
		<div className="flex flex-col-reverse">
			<dt className="text-xs text-muted-foreground">{label}</dt>
			<dd className="text-sm font-medium text-foreground tabular-nums">
				{value}
			</dd>
		</div>
	);
}
