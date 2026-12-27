import type { ReactNode } from "react";

import { api } from "@convex/_generated/api";
import { useMutation, useQuery } from "convex/react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { authClient } from "@/lib/auth-client";
import { errorMessage } from "@/lib/errors";

export function SecuritySettings() {
	return (
		<section aria-labelledby="security-heading" className="space-y-8">
			<h2
				className="text-base font-medium text-foreground"
				id="security-heading"
			>
				Sign-in and access
			</h2>
			<Passkeys />
			<Sessions />
			<ApiKeys />
		</section>
	);
}

interface AuthResult<T> {
	data: T | null;
	error: unknown;
}

async function loadList<T>(
	fetchList: () => Promise<AuthResult<T[]>>
): Promise<T[] | "error"> {
	try {
		const { data, error } = await fetchList();
		return error || !data ? "error" : data;
	} catch {
		return "error";
	}
}

/** Better-Auth endpoints are plain requests, so lists are refetched by hand. */
function useAuthList<T>(fetchList: () => Promise<AuthResult<T[]>>) {
	const [items, setItems] = useState<T[] | "error">();

	useEffect(() => {
		let cancelled = false;
		void (async () => {
			const loaded = await loadList(fetchList);
			if (!cancelled) setItems(loaded);
		})();
		return () => {
			cancelled = true;
		};
	}, [fetchList]);

	const reload = useCallback(async () => {
		setItems(await loadList(fetchList));
	}, [fetchList]);

	return { items, reload };
}

function authErrorMessage(error: unknown, fallback: string) {
	if (!error || typeof error !== "object") return fallback;
	const { code, message } = error as { code?: string; message?: string };
	if (code === "SESSION_NOT_FRESH") {
		return "For your security, sign out and back in first.";
	}
	return message || fallback;
}

function formatDate(value: Date | string | number) {
	return new Date(value).toLocaleDateString(undefined, { dateStyle: "medium" });
}

const listPasskeys = () => authClient.passkey.listUserPasskeys();

function Passkeys() {
	const { items: passkeys, reload } = useAuthList(listPasskeys);
	const [adding, setAdding] = useState(false);
	const [removing, setRemoving] = useState<{ id: string; name: string }>();

	async function add() {
		setAdding(true);
		try {
			const result = await authClient.passkey.addPasskey();
			if (result?.error) {
				const { code } = result.error as { code?: string };
				// Closing the browser's sheet is a decision, not a failure.
				if (code !== "ERROR_CEREMONY_ABORTED") {
					toast.error(
						authErrorMessage(result.error, "Couldn't add a passkey.")
					);
				}
				return;
			}
			toast.success("Passkey added");
			await reload();
		} catch (error) {
			toast.error(errorMessage(error, "Couldn't add a passkey."));
		} finally {
			setAdding(false);
		}
	}

	return (
		<AccessGroup
			action={
				<Button disabled={adding} onClick={add} size="sm" variant="outline">
					Add passkey
				</Button>
			}
			description="Sign in with Face ID, Touch ID or your device PIN instead of an email link."
			failed={passkeys === "error"}
			title="Passkeys"
		>
			{Array.isArray(passkeys) &&
				passkeys.map((passkey) => {
					const name = passkey.name || "Passkey";
					return (
						<AccessRow
							detail={
								passkey.createdAt && `Added ${formatDate(passkey.createdAt)}`
							}
							key={passkey.id}
							onRemove={() => setRemoving({ id: passkey.id, name })}
							removeLabel="Remove"
							title={name}
						/>
					);
				})}
			<ConfirmDialog
				confirmLabel="Remove passkey"
				description="You won't be able to sign in with it any more. Email links keep working."
				onConfirm={async () => {
					if (!removing) return;
					const { error } = await authClient.passkey.deletePasskey({
						id: removing.id,
					});
					if (error) {
						toast.error(
							authErrorMessage(error, "Couldn't remove this passkey.")
						);
						return false;
					}
					await reload();
				}}
				onOpenChange={(open) => !open && setRemoving(undefined)}
				open={removing !== undefined}
				title={`Remove ${removing?.name ?? "passkey"}?`}
			/>
		</AccessGroup>
	);
}

const BROWSERS = [
	["Edg/", "Edge"],
	["OPR/", "Opera"],
	["Firefox/", "Firefox"],
	["Chrome/", "Chrome"],
	["Safari/", "Safari"],
] as const;
const SYSTEMS = [
	["iPhone", "iPhone"],
	["iPad", "iPad"],
	["Android", "Android"],
	["Mac OS X", "macOS"],
	["Windows", "Windows"],
	["Linux", "Linux"],
] as const;

function describeDevice(userAgent: string | null | undefined) {
	const find = (table: ReadonlyArray<readonly [string, string]>) =>
		table.find(([token]) => userAgent?.includes(token))?.[1];
	const browser = find(BROWSERS);
	const system = find(SYSTEMS);
	if (browser && system) return `${browser} on ${system}`;
	return browser ?? system ?? "Unknown device";
}

const listSessions = () => authClient.listSessions();

function Sessions() {
	const { data: current } = authClient.useSession();
	const { items: sessions, reload } = useAuthList(listSessions);

	return (
		<AccessGroup
			description="Browsers signed in to your account."
			failed={sessions === "error"}
			title="Sessions"
		>
			{Array.isArray(sessions) &&
				sessions.map((session) => {
					const isCurrent = session.token === current?.session.token;
					return (
						<AccessRow
							detail={
								isCurrent
									? "This browser"
									: `Signed in ${formatDate(session.createdAt)}`
							}
							key={session.id}
							onRemove={
								isCurrent
									? undefined
									: async () => {
											const { error } = await authClient.revokeSession({
												token: session.token,
											});
											if (error) {
												toast.error(
													authErrorMessage(error, "Couldn't end this session.")
												);
											}
											await reload();
										}
							}
							removeLabel="Sign out"
							title={describeDevice(session.userAgent)}
						/>
					);
				})}
		</AccessGroup>
	);
}

function ApiKeys() {
	const keys = useQuery(api.apiKeys.list);
	const revoke = useMutation(api.apiKeys.revoke);

	// Keys only come from the command line tool, so most people have none.
	if (!keys || keys.length === 0) return null;

	return (
		<AccessGroup
			description="Command line tools and assistants that can read your library."
			title="Connected tools"
		>
			{keys.map((key) => (
				<AccessRow
					detail={
						key.lastUsedAt
							? `Last used ${formatDate(key.lastUsedAt)}`
							: `Added ${formatDate(key._creationTime)}`
					}
					key={key._id}
					onRemove={async () => {
						try {
							await revoke({ id: key._id });
						} catch (error) {
							toast.error(
								errorMessage(error, "Couldn't disconnect this tool.")
							);
						}
					}}
					removeLabel="Disconnect"
					title={key.name}
				/>
			))}
		</AccessGroup>
	);
}

interface AccessGroupProps {
	title: string;
	description: string;
	action?: ReactNode;
	failed?: boolean;
	children: ReactNode;
}

function AccessGroup({
	title,
	description,
	action,
	failed,
	children,
}: AccessGroupProps) {
	return (
		<div>
			<div className="flex items-start justify-between gap-6">
				<div>
					<h3 className="text-sm text-foreground">{title}</h3>
					<p className="text-xs text-muted-foreground">{description}</p>
				</div>
				{action}
			</div>
			{failed && (
				<p className="mt-3 text-sm text-destructive" role="alert">
					Couldn't load this list. Reload the page to try again.
				</p>
			)}
			<ul className="mt-2 divide-y divide-border/60">{children}</ul>
		</div>
	);
}

interface AccessRowProps {
	title: string;
	detail: ReactNode;
	removeLabel: string;
	onRemove?: () => void;
}

function AccessRow({ title, detail, removeLabel, onRemove }: AccessRowProps) {
	return (
		<li className="flex min-h-12 items-center justify-between gap-4 py-2">
			<div className="min-w-0">
				<p className="truncate text-sm text-foreground">{title}</p>
				<p className="text-xs text-muted-foreground">{detail}</p>
			</div>
			{onRemove && (
				<Button
					aria-label={`${removeLabel}: ${title}`}
					onClick={onRemove}
					size="sm"
					variant="ghost"
				>
					{removeLabel}
				</Button>
			)}
		</li>
	);
}
