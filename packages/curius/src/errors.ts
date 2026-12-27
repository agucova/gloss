/**
 * Why a Curius request failed, as reported to our server and shown to the
 * user. Nothing Curius sent is ever part of the report.
 */
export type CuriusFailure =
	/** The user has to log in to Curius again. */
	| "login_required"
	/** Curius doesn't accept this from our extension. Only they can change it. */
	| "not_permitted"
	/** Offline, timed out, rate limited, or Curius is having trouble. */
	| "unreachable"
	/** Curius answered in a way we don't know. Their API may have changed. */
	| "unexpected_response";

export class CuriusError extends Error {
	readonly reason: CuriusFailure;

	constructor(reason: CuriusFailure, message: string, options?: ErrorOptions) {
		super(message, options);
		this.name = "CuriusError";
		this.reason = reason;
	}
}

export function reasonForStatus(status: number): CuriusFailure {
	if (status === 401) return "login_required";
	// Curius refuses requests from origins it doesn't know, which is how it
	// answers every write from an extension it hasn't approved.
	if (status === 403) return "not_permitted";
	if (status === 408 || status === 429 || status >= 500) return "unreachable";
	return "unexpected_response";
}
