/**
 * What Gloss tells people about its connection to Curius. Shared by the
 * popup, the homepage and settings, and free of imports so that any of them
 * can use it without loading the Curius client.
 */

export type PauseCause = "login" | "unreachable" | "changed";

export interface PauseNotice {
	text: string;
	link: { label: string; href: string };
}

const DETAILS = { label: "Details", href: "/settings#curius" };

/** Removals come first, since what someone removed is still public. */
function removalNotice(cause: PauseCause, removing: number): PauseNotice {
	const [things, them] =
		removing === 1
			? ["1 thing you removed is", "it"]
			: [`${removing} things you removed are`, "them"];
	const text = `${things} still public on Curius`;
	switch (cause) {
		case "login":
			return {
				text: `${text}. Log in and we'll remove ${them}.`,
				link: { label: "Log in to Curius", href: "/connect/curius" },
			};
		case "unreachable":
			return {
				text: `${text}. We'll remove ${them} as soon as we can.`,
				link: DETAILS,
			};
		case "changed":
			return {
				text: `${text}, and Gloss can't remove ${them} until it's updated. You can delete ${them} there.`,
				link: { label: "Open Curius", href: "https://curius.app" },
			};
	}
}

/**
 * The one line shown while syncing with Curius is paused. `href` is a path
 * within the Gloss web app, or a full address on Curius.
 *
 * `waiting` is the number of saves not yet sent to Curius. It stays 0 for as
 * long as saving to Curius is switched off. `removing` is how many of those are
 * removals rather than saves.
 */
export function pauseNotice(pause: {
	cause: PauseCause;
	waiting: number;
	removing?: number;
}): PauseNotice {
	const { cause, waiting, removing = 0 } = pause;
	if (removing > 0) return removalNotice(cause, removing);
	const saves = waiting === 1 ? "1 save is" : `${waiting} saves are`;
	switch (cause) {
		case "login":
			return {
				text:
					waiting > 0
						? `Syncing to Curius is paused. ${saves} waiting, safe in Gloss.`
						: "Syncing to Curius is paused. Your saves are safe in Gloss.",
				link: { label: "Log in to Curius", href: "/connect/curius" },
			};
		case "unreachable":
			return {
				text:
					waiting > 0
						? `Syncing to Curius is temporarily paused. ${saves} safe in Gloss and will catch up.`
						: "Syncing to Curius is temporarily paused. It will resume by itself.",
				link: DETAILS,
			};
		case "changed":
			return {
				text: "Syncing to Curius is paused until Gloss is updated. Your saves are safe here.",
				link: DETAILS,
			};
	}
}

/** Shown when Curius turns down saves made from Gloss. */
export const REFUSED_NOTICE =
	"Curius isn't accepting saves from Gloss right now. Yours are safe here.";
