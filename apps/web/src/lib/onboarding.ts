/** Whether the welcome step has been dismissed on this device. */
export const WELCOME_DONE_KEY = "gloss.onboarding.welcomeDone";

/** Set from the first visit to the welcome page until it's finished or dismissed. */
const SETTING_UP_KEY = "gloss.onboarding.settingUp";
const NO_CURIUS_KEY = "gloss.onboarding.noCurius";

function readFlag(key: string): boolean {
	try {
		return window.localStorage.getItem(key) === "1";
	} catch {
		return false;
	}
}

function writeFlag(key: string, value: boolean): void {
	try {
		if (value) window.localStorage.setItem(key, "1");
		else window.localStorage.removeItem(key);
	} catch {
		// Storage blocked. At worst, the welcome page shows again or isn't offered.
	}
}

interface OnboardingProfile {
	username?: string;
	highlightCount: number;
	bookmarkCount: number;
	friendCount: number;
}

export function hasCompletedWelcome(): boolean {
	return readFlag(WELCOME_DONE_KEY);
}

export function markWelcomeDone(): void {
	writeFlag(WELCOME_DONE_KEY, true);
}

/** Whether pages that end a step should lead back to the welcome page. */
export function isSettingUp(): boolean {
	return readFlag(SETTING_UP_KEY);
}

export function setSettingUp(value: boolean): void {
	writeFlag(SETTING_UP_KEY, value);
}

export function saysNoCurius(): boolean {
	return readFlag(NO_CURIUS_KEY);
}

export function setNoCurius(value: boolean): void {
	writeFlag(NO_CURIUS_KEY, value);
}

/**
 * Where a signed-in person belongs. The flag only covers this device, so an
 * account that already has anything in it counts as onboarded everywhere.
 */
export function nextOnboardingStep(
	profile: OnboardingProfile | null
): "/u/setup" | "/welcome" | "/" {
	if (!profile?.username) return "/u/setup";
	const isEmpty =
		profile.highlightCount + profile.bookmarkCount + profile.friendCount === 0;
	return isEmpty && !hasCompletedWelcome() ? "/welcome" : "/";
}
