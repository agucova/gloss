import { api } from "@convex/_generated/api";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { toast } from "sonner";

import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { authClient } from "@/lib/auth-client";

import { Avatar } from "./ui/avatar";
import { Button } from "./ui/button";
import { Skeleton } from "./ui/skeleton";

export default function UserMenu() {
	const navigate = useNavigate();
	const me = useQuery(api.users.getMe);

	if (!me) return <Skeleton className="h-9 w-9 rounded-md sm:w-24" />;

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
				render={<Button className="px-1.5 sm:px-2" variant="ghost" />}
			>
				<Avatar image={me.image} name={me.name} size="xs" />
				<span className="hidden max-w-40 truncate sm:block">{me.name}</span>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end">
				<DropdownMenuGroup>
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
