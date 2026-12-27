/** Whether the welcome step has been dismissed on this device. */
export const WELCOME_DONE_KEY = "gloss.onboarding.welcomeDone";

interface OnboardingProfile {
	username?: string;
	highlightCount: number;
	bookmarkCount: number;
	friendCount: number;
}

export function hasCompletedWelcome(): boolean {
	try {
		return window.localStorage.getItem(WELCOME_DONE_KEY) === "1";
	} catch {
		return false;
	}
}

export function markWelcomeDone(): void {
	try {
		window.localStorage.setItem(WELCOME_DONE_KEY, "1");
	} catch {
		// Storage blocked. The welcome page may show again, which is harmless.
	}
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
