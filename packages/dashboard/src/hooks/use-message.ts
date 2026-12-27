import { useCallback, useEffect, useState } from "react";

const SHOWN_MS = 6000;

export interface Message {
	text: string;
	undo?: () => void;
}

/** One message at a time. It stays while it is pointed at or focused. */
export function useMessage() {
	const [message, setMessage] = useState<Message>();
	const [isHeld, setIsHeld] = useState(false);

	useEffect(() => {
		if (!message || isHeld) return;
		const timer = setTimeout(() => setMessage(undefined), SHOWN_MS);
		return () => clearTimeout(timer);
	}, [isHeld, message]);

	const close = useCallback(() => {
		setMessage(undefined);
		setIsHeld(false);
	}, []);

	return { message, say: setMessage, close, setIsHeld };
}
