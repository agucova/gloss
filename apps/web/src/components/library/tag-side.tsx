import { cn } from "@gloss/dashboard";
import { Link } from "@tanstack/react-router";

export interface SideTag {
	name: string;
	count?: number;
}

/** Past this, people find a tag faster on its own screen. */
const MAX_TAGS = 24;
/** On narrow screens the tags sit above the list, and mustn't push it away. */
const MAX_NARROW = 5;
const MAX_PHONE = 2;

interface TagSideProps {
	to: "/library" | "/read-later";
	/** Most used first. Undefined while loading. */
	tags: SideTag[] | undefined;
	selected: string | undefined;
}

export function TagSide({ to, tags, selected }: TagSideProps) {
	if (tags?.length === 0 && !selected)
		return <div className="max-[920px]:hidden" />;
	const listed = tags?.slice(0, MAX_TAGS) ?? [];
	// Always there to be cleared, wherever it ranks.
	if (selected && !listed.some(({ name }) => name === selected)) {
		listed.unshift(
			tags?.find(({ name }) => name === selected) ?? { name: selected }
		);
	}

	return (
		<nav aria-label="Tags">
			<h2 className="g-label mb-2 max-[920px]:sr-only">Tags</h2>
			<ul className="flex flex-wrap gap-2 min-[920px]:block">
				{listed.map(({ name, count }, index) => {
					const isSelected = name === selected;
					return (
						<li
							className={cn(
								"max-w-full min-w-0",
								!isSelected &&
									(index >= MAX_NARROW
										? "max-[920px]:hidden"
										: index >= MAX_PHONE && "max-[560px]:hidden")
							)}
							key={name}
						>
							<Link
								aria-current={isSelected ? "true" : undefined}
								className={cn(
									"flex min-h-8 items-center gap-2 rounded-md px-2.5 text-sm min-[920px]:-mx-2.5 pointer-coarse:min-h-11",
									isSelected
										? "bg-wash font-semibold"
										: "text-soft hover:bg-wash hover:text-ink max-[920px]:bg-wash max-[920px]:text-ink"
								)}
								search={(current) => ({
									...current,
									tag: isSelected ? undefined : name,
								})}
								title={isSelected ? "Show every page" : undefined}
								to={to}
							>
								<span className="min-w-0 truncate">{tagLabel(name)}</span>
								{count !== undefined && (
									<span className="ml-auto font-normal text-soft tabular-nums">
										{count.toLocaleString()}
										<span className="sr-only"> pages</span>
									</span>
								)}
							</Link>
						</li>
					);
				})}
				<li>
					<Link
						className="flex min-h-8 items-center text-sm min-[920px]:mt-1 pointer-coarse:min-h-11"
						to="/tags"
					>
						<span className="g-text-button">All tags</span>
					</Link>
				</li>
			</ul>
		</nav>
	);
}

/** The one built-in tag shown among people's own. */
export function tagLabel(name: string) {
	return name === "favorites" ? "Favorites" : name;
}
