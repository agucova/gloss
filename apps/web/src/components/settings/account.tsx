import { api } from "@convex/_generated/api";
import { useNavigate } from "@tanstack/react-router";
import { useAction, useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth-client";
import { errorMessage } from "@/lib/errors";

const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/;

export function AccountSettings() {
	const me = useQuery(api.users.getMe);
	if (!me) return null;

	return (
		<section aria-labelledby="account-heading" className="space-y-5">
			<div>
				<h2
					className="text-base font-medium text-foreground"
					id="account-heading"
				>
					Account
				</h2>
				<p className="mt-1 text-sm break-words text-muted-foreground">
					Signed in as {me.email}
				</p>
			</div>
			<UsernameForm current={me.username ?? ""} key={me.username} />
			<ExportRow />
			<DeleteRow username={me.username ?? ""} />
		</section>
	);
}

function UsernameForm({ current }: { current: string }) {
	const setUsername = useMutation(api.users.setUsername);
	const [value, setValue] = useState(current);
	const [checked, setChecked] = useState("");
	const [busy, setBusy] = useState(false);

	const changed = value !== current;
	const valid = USERNAME_PATTERN.test(value);
	const availability = useQuery(
		api.users.checkUsername,
		checked ? { username: checked } : "skip"
	);

	useEffect(() => {
		const timer = setTimeout(
			() => setChecked(changed && valid ? value : ""),
			250
		);
		return () => clearTimeout(timer);
	}, [changed, valid, value]);

	const answer = checked === value ? availability : undefined;

	let hint = "Your profile address. Links to the old one stop working.";
	if (changed && !valid) {
		hint = "Use 3 to 20 lowercase letters, numbers or underscores.";
	} else if (changed && answer) {
		hint = answer.available
			? `@${value} is available.`
			: (answer.reason ?? `@${value} isn't available.`);
	}

	return (
		<form
			onSubmit={async (event) => {
				event.preventDefault();
				setBusy(true);
				try {
					await setUsername({ username: value });
					toast.success("Username changed");
				} catch (error) {
					toast.error(errorMessage(error, "Couldn't change your username."));
				} finally {
					setBusy(false);
				}
			}}
		>
			<label className="text-sm text-foreground" htmlFor="username">
				Username
			</label>
			<div className="mt-1.5 flex gap-2">
				<Input
					aria-describedby="username-hint"
					aria-invalid={changed && (!valid || answer?.available === false)}
					autoCapitalize="none"
					autoComplete="off"
					id="username"
					onChange={(event) => setValue(event.target.value.toLowerCase())}
					spellCheck={false}
					value={value}
				/>
				<Button
					disabled={!changed || !valid || !answer?.available || busy}
					type="submit"
					variant="outline"
				>
					Change
				</Button>
			</div>
			<p
				aria-live="polite"
				className="mt-1.5 text-xs text-muted-foreground"
				id="username-hint"
			>
				{hint}
			</p>
		</form>
	);
}

function ExportRow() {
	const exportData = useAction(api.users.exportData);
	const [busy, setBusy] = useState(false);

	async function download() {
		setBusy(true);
		try {
			const json = await exportData({});
			const url = URL.createObjectURL(
				new Blob([json], { type: "application/json" })
			);
			const link = document.createElement("a");
			link.href = url;
			link.download = `gloss-export-${new Date().toISOString().slice(0, 10)}.json`;
			link.click();
			// Revoking in the same task can cancel the download in Safari.
			setTimeout(() => URL.revokeObjectURL(url), 60_000);
		} catch (error) {
			toast.error(errorMessage(error, "Couldn't export your data."));
		} finally {
			setBusy(false);
		}
	}

	return (
		<div className="flex items-center justify-between gap-6">
			<div>
				<p className="text-sm text-foreground">Your data</p>
				<p className="text-xs text-muted-foreground">
					Everything you've saved, highlighted and written, as a JSON file.
				</p>
			</div>
			<Button disabled={busy} onClick={download} variant="outline">
				{busy ? "Preparing…" : "Export"}
			</Button>
		</div>
	);
}

function DeleteRow({ username }: { username: string }) {
	const navigate = useNavigate();
	const deleteAccount = useMutation(api.users.deleteAccount);
	const [open, setOpen] = useState(false);
	const [typed, setTyped] = useState("");
	// An account that never chose a username still has to be deletable.
	const expected = username || "delete";

	async function confirm() {
		try {
			await deleteAccount({ confirmUsername: username });
		} catch (error) {
			toast.error(errorMessage(error, "Couldn't delete your account."));
			return false;
		}
		// The session went with the account; this only clears the local copy, so
		// the server refusing it is expected.
		await authClient.signOut().catch(() => undefined);
		await navigate({ to: "/" });
		toast.success("Your account has been deleted");
	}

	return (
		<div className="flex items-center justify-between gap-6">
			<div>
				<p className="text-sm text-foreground">Leave Gloss</p>
				<p className="text-xs text-muted-foreground">
					Removes your highlights, bookmarks, comments and friendships.
				</p>
			</div>
			<Button
				onClick={() => {
					setTyped("");
					setOpen(true);
				}}
				variant="destructive"
			>
				Delete account
			</Button>
			<ConfirmDialog
				canConfirm={typed.trim().toLowerCase() === expected}
				confirmLabel="Delete account"
				description="This removes everything you've made in Gloss, for you and your friends. It can't be undone, so export your data first if you want a copy."
				onConfirm={confirm}
				onOpenChange={setOpen}
				open={open}
				title="Delete your account?"
			>
				<label className="text-sm text-foreground" htmlFor="confirm-delete">
					Type <span className="font-medium">{expected}</span> to confirm
				</label>
				<Input
					autoCapitalize="none"
					autoComplete="off"
					className="mt-1.5"
					id="confirm-delete"
					onChange={(event) => setTyped(event.target.value)}
					spellCheck={false}
					value={typed}
				/>
			</ConfirmDialog>
		</div>
	);
}
