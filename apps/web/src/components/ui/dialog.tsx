import type { ReactNode } from "react";

import { AlertDialog } from "@base-ui/react/alert-dialog";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";

const BACKDROP =
	"fixed inset-0 z-50 bg-black/40 transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none";
const POPUP =
	"fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-edge bg-lift p-6 shadow-(--shadow) transition-[opacity,scale] duration-150 outline-none data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-starting-style:scale-[0.98] data-starting-style:opacity-0 motion-reduce:transition-none";

interface DialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: string;
	children: ReactNode;
}

export function Dialog({ open, onOpenChange, title, children }: DialogProps) {
	return (
		<DialogPrimitive.Root onOpenChange={onOpenChange} open={open}>
			<DialogPrimitive.Portal>
				<DialogPrimitive.Backdrop className={BACKDROP} />
				<DialogPrimitive.Popup className={POPUP}>
					<div className="mb-6 flex items-center justify-between">
						<DialogPrimitive.Title className="g-dialog-title text-foreground">
							{title}
						</DialogPrimitive.Title>
						<DialogPrimitive.Close
							aria-label="Close"
							render={
								<Button className="-mr-2" size="icon-sm" variant="ghost" />
							}
						>
							<X />
						</DialogPrimitive.Close>
					</div>
					{children}
				</DialogPrimitive.Popup>
			</DialogPrimitive.Portal>
		</DialogPrimitive.Root>
	);
}

interface ConfirmDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: string;
	description: ReactNode;
	confirmLabel: string;
	/** `bad` for deleting something. */
	tone?: "main" | "bad";
	/** Keeps the confirm button disabled until the caller is satisfied. */
	canConfirm?: boolean;
	/** Resolves to close the dialog; report failures and return `false` to keep it open. */
	onConfirm: () => Promise<boolean | void>;
	children?: ReactNode;
}

export function ConfirmDialog({
	open,
	onOpenChange,
	title,
	description,
	confirmLabel,
	tone = "bad",
	canConfirm = true,
	onConfirm,
	children,
}: ConfirmDialogProps) {
	const [busy, setBusy] = useState(false);

	async function confirm() {
		setBusy(true);
		try {
			if ((await onConfirm()) !== false) onOpenChange(false);
		} finally {
			setBusy(false);
		}
	}

	return (
		<AlertDialog.Root onOpenChange={onOpenChange} open={open}>
			<AlertDialog.Portal>
				<AlertDialog.Backdrop className={BACKDROP} />
				<AlertDialog.Popup className={POPUP}>
					<form
						onSubmit={(event) => {
							event.preventDefault();
							// Portaled events still bubble through the React tree.
							event.stopPropagation();
							if (canConfirm && !busy) void confirm();
						}}
					>
						<AlertDialog.Title className="g-dialog-title text-foreground">
							{title}
						</AlertDialog.Title>
						<AlertDialog.Description className="mt-2 text-sm leading-relaxed text-muted-foreground">
							{description}
						</AlertDialog.Description>
						{children && <div className="mt-4">{children}</div>}
						<div className="mt-6 flex justify-end gap-2">
							<AlertDialog.Close
								disabled={busy}
								render={<Button type="button" variant="ghost" />}
							>
								Cancel
							</AlertDialog.Close>
							<Button
								disabled={!canConfirm || busy}
								type="submit"
								variant={tone === "bad" ? "destructive" : "default"}
							>
								{confirmLabel}
							</Button>
						</div>
					</form>
				</AlertDialog.Popup>
			</AlertDialog.Portal>
		</AlertDialog.Root>
	);
}
