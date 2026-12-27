const MESSAGES: Record<string, string> = {
	access_denied: "Sign-in was cancelled. Nothing was shared with Gloss.",
	account_not_linked:
		"That email already has a Gloss account. Sign in with an email link instead.",
	"email_doesn't_match":
		"That account uses a different email address from your Gloss account.",
	expired_token: "That link has expired. Request a new one below.",
	invalid_token:
		"That link has already been used or isn't valid. Request a new one below.",
	state_mismatch: "That sign-in attempt timed out. Please try again.",
	please_restart_the_process:
		"That sign-in attempt timed out. Please try again.",
};

/** Explain an `?error=` code Better-Auth appended to the login URL. */
export function signInErrorMessage(code: string): string {
	return (
		MESSAGES[code.toLowerCase()] ?? "Signing in didn't work. Please try again."
	);
}
