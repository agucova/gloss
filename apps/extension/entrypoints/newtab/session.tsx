/** @jsxImportSource react */
import { clearSnapshot } from "@gloss/dashboard";
import {
	createContext,
	type ReactNode,
	useContext,
	useEffect,
	useMemo,
	useState,
} from "react";

import { onAuthChange } from "../../utils/auth-state";
import { sendMessage } from "../../utils/messages";

export type Session =
	| { status: "checking" }
	| { status: "signed-in"; userId: string }
	| { status: "signed-out" }
	/** The server can't be reached; `userId` is who was last signed in. */
	| { status: "unreachable"; userId?: string };

async function checkSession(): Promise<Session> {
	try {
		const { reason, user } = await sendMessage({ type: "GET_AUTH_STATUS" });
		if (reason === "unreachable" || !navigator.onLine) {
			return { status: "unreachable", userId: user?._id };
		}
		return user
			? { status: "signed-in", userId: user._id }
			: { status: "signed-out" };
	} catch {
		return { status: "unreachable" };
	}
}

function useSessionCheck(): Session {
	const [session, setSession] = useState<Session>({ status: "checking" });
	useEffect(() => {
		let latest = 0;
		async function check() {
			latest += 1;
			const run = latest;
			const next = await checkSession();
			if (run !== latest) return;
			if (next.status === "signed-out") clearSnapshot();
			setSession(next);
		}
		void check();
		const stopListening = onAuthChange(() => void check());
		window.addEventListener("online", check);
		window.addEventListener("offline", check);
		return () => {
			latest = -1;
			stopListening();
			window.removeEventListener("online", check);
			window.removeEventListener("offline", check);
		};
	}, []);
	return session;
}

const SessionContext = createContext<Session>({ status: "checking" });

export function SessionProvider({ children }: { children: ReactNode }) {
	return <SessionContext value={useSessionCheck()}>{children}</SessionContext>;
}

export function useSession(): Session {
	return useContext(SessionContext);
}

// The background service worker holds the session; this page only borrows its
// short-lived token.
async function fetchAccessToken({
	forceRefreshToken,
}: {
	forceRefreshToken: boolean;
}): Promise<string | null> {
	try {
		const response = await sendMessage({
			type: "GET_CONVEX_JWT",
			forceRefresh: forceRefreshToken,
		});
		return "token" in response ? response.token : null;
	} catch {
		return null;
	}
}

/** Auth state in the shape `ConvexProviderWithAuth` expects. */
export function useExtensionAuth() {
	const { status } = useSession();
	return useMemo(
		() => ({
			isLoading: status === "checking",
			isAuthenticated: status === "signed-in",
			fetchAccessToken,
		}),
		[status]
	);
}
