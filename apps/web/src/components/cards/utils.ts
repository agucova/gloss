export interface Saved {
	_creationTime: number;
	/** Set for imports, which keep the date they were first saved elsewhere. */
	savedAt?: number;
}

/** When the person saved this, which is also how lists are ordered. */
export function savedTime(item: Saved): number {
	return item.savedAt ?? item._creationTime;
}

/** Where one of the viewer's own items stands on Curius, as the server says. */
export interface CuriusFields {
	importSource?: string;
	toCurius?: boolean;
	curius?: {
		state: "none" | "waiting" | "sent";
		createdByGloss: boolean;
		/** Asked for, but until it's done the copy is still public. */
		removing?: true;
	};
}
