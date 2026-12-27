/**
 * When trouble with Curius is worth telling someone about.
 *
 * Most failures pass by themselves, so each cause has to last for a while
 * before it counts as a pause. These are pure functions over one stored record.
 */

import type { PauseCause } from "./copy";
import type { CuriusFailure } from "./errors";

export interface Trouble {
	cause: PauseCause;
	/** First failure of this run. */
	since: number;
	lastAt: number;
	failures: number;
}

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const PAUSE_TIMINGS = {
	/** A missing login has to be seen again after this long. */
	loginRecheckMs: MINUTE,
	unreachableMs: DAY,
	/** The same, while saves are waiting to be sent. */
	unreachableWaitingMs: 2 * HOUR,
	changedMs: 30 * MINUTE,
};

export type PauseTimings = typeof PAUSE_TIMINGS;

export function causeOf(reason: CuriusFailure): PauseCause {
	if (reason === "login_required") return "login";
	return reason === "unreachable" ? "unreachable" : "changed";
}

export function addFailure(
	previous: Trouble | null,
	cause: PauseCause,
	now: number
): Trouble {
	if (previous?.cause !== cause) {
		return { cause, since: now, lastAt: now, failures: 1 };
	}
	return { ...previous, lastAt: now, failures: previous.failures + 1 };
}

/** Whether this trouble has lasted long enough to show as a pause. */
export function isPaused(
	trouble: Trouble,
	waiting: number,
	now: number,
	timings: PauseTimings = PAUSE_TIMINGS
): boolean {
	const observed = trouble.lastAt - trouble.since;
	const lasted = now - trouble.since;
	switch (trouble.cause) {
		case "login":
			return observed >= timings.loginRecheckMs;
		case "unreachable":
			return (
				lasted >= timings.unreachableMs ||
				(waiting > 0 &&
					trouble.failures >= 3 &&
					lasted >= timings.unreachableWaitingMs)
			);
		case "changed":
			return trouble.failures >= 3 && observed >= timings.changedMs;
	}
}
