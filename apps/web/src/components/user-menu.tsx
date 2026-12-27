import { api } from "@convex/_generated/api";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { toast } from "sonner";

import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { authClient } from "@/lib/auth-client";

import { Avatar } from "./ui/avatar";
import { Skeleton } from "./ui/skeleton";

export default function UserMenu() {
	const navigate = useNavigate();
	const me = useQuery(api.users.getMe);

	if (!me) return <Skeleton className="size-11 rounded-full" />;

	async function signOut() {
		const { error } = await authClient.signOut();
		if (error) {
			toast.error("Couldn't sign you out. Please try again.");
			return;
		}
		await navigate({ to: "/" });
	}

	return (
		<DropdownMenu>
			<DropdownMenuTrigger
				aria-label={`Account menu for ${me.name}`}
				className="-mr-1 grid size-11 shrink-0 cursor-pointer place-items-center rounded-full"
			>
				<Avatar image={me.image} name={me.name} personId="you" />
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end">
				<DropdownMenuGroup>
					<DropdownMenuLabel>
						{me.name}
						{me.username && (
							<span className="g-details block">@{me.username}</span>
						)}
					</DropdownMenuLabel>
					<DropdownMenuItem onClick={() => navigate({ to: "/profile" })}>
						Profile
					</DropdownMenuItem>
					<DropdownMenuItem onClick={() => navigate({ to: "/settings" })}>
						Settings
					</DropdownMenuItem>
					<DropdownMenuSeparator />
					<DropdownMenuItem onClick={signOut}>Sign out</DropdownMenuItem>
				</DropdownMenuGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
