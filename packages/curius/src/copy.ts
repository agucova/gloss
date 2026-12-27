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

/**
 * The one line shown while syncing with Curius is paused. `href` is a path
 * within the Gloss web app.
 *
 * `waiting` is the number of saves not yet sent to Curius. It stays 0 for as
 * long as saving to Curius is switched off.
 */
export function pauseNotice(pause: {
	cause: PauseCause;
	waiting: number;
}): PauseNotice {
	const { cause, waiting } = pause;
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
