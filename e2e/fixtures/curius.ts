/**
 * Curius, as tests see it. The real site is never contacted.
 *
 * - The server's half: Gloss's dev deployment answers its own Curius requests
 *   for `.test` users from a stand-in (convex/curiusFake.ts), set up here.
 * - The browser's half: `CuriusSite`, a login page that curius.app resolves to.
 *   Only the user logs in there. Gloss itself must not ask it for anything.
 */

import type { AddressInfo } from "node:net";

import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { api } from "../../convex/_generated/api";
import { CONVEX_SITE_URL, type TestUser, WEB_URL } from "./backend";

const SESSION_COOKIE = "__Secure-better-auth.session_token";

// ─── Server side ────────────────────────────────────

export interface CuriusBookmark {
	url: string;
	title?: string;
	note?: string;
	toRead?: boolean;
	favorite?: boolean;
	createdAt?: string;
	/** Null marks one that was deleted. */
	highlights?: (string | null)[];
	tags?: string[];
	/** Positions in `highlights` that someone else commented on. */
	commented?: number[];
	/** The user's own comments, by position in `highlights`. */
	comments?: {
		on: number;
		text: string;
		createdAt?: string;
		/** Index in this list of the comment it answers. */
		replyTo?: number;
	}[];
}

export interface CuriusSetup {
	/** Whether saves may be sent. "paused" is the emergency stop. */
	savingToCurius?: boolean | "paused";
	/** Overrides of TIMINGS in convex/lib/curiusSync.ts, in milliseconds. */
	timings?: Record<string, number>;
	account?: { id: string; name: string; handle: string };
	library?: CuriusBookmark[];
	friendHighlights?: {
		url: string;
		text: string;
		title?: string;
		author: { id: string; name: string; handle?: string };
	}[];
	following?: { id: string; name: string; handle: string }[];
	/** Answer every request with this status. Null goes back to normal. */
	failWith?: number | null;
	/** The same, for requests that change something. */
	failWritesWith?: number | null;
}

export interface CuriusState {
	requests: {
		method: string;
		procedure: string;
		input: Record<string, unknown>;
		status: number;
	}[];
	writes: CuriusState["requests"];
	library: CuriusBookmark[];
}

/** Change a user's stand-in, keeping what isn't given, and read its state. */
export async function curius(
	user: TestUser,
	setup: CuriusSetup = {}
): Promise<CuriusState> {
	const request = () =>
		fetch(`${CONVEX_SITE_URL}/api/_dev/curius`, {
			method: "POST",
			headers: { "Content-Type": "application/json", Origin: WEB_URL },
			body: JSON.stringify({ email: user.email, ...setup }),
		});
	const response = await request().catch(request);
	if (!response.ok) {
		throw new Error(`Curius stand-in: ${await response.text()}`);
	}
	return (await response.json()) as CuriusState;
}

export const curiusAccount = (user: TestUser) => ({
	id: `curius-${user.username}`,
	name: `${user.name} on Curius`,
	handle: `c-${user.username}`,
});

/** Hand over a login, as the extension does. Any value works for a stand-in. */
export function beginConnect(user: TestUser) {
	return user.client.action(api.curius.beginConnect, {
		session: { name: SESSION_COOKIE, value: `e2e-${randomUUID()}` },
	});
}

/** Connect without the interface, and wait for the import to finish. */
export async function connectCurius(
	user: TestUser,
	{
		sendNewSaves,
		visibility = "friends",
		...setup
	}: CuriusSetup & {
		sendNewSaves?: boolean;
		/** Who sees what is imported. */
		visibility?: "private" | "friends" | "public";
	} = {}
): Promise<void> {
	await curius(user, { account: curiusAccount(user), ...setup });
	const result = await beginConnect(user);
	if ("error" in result) throw new Error(`Couldn't connect: ${result.error}`);
	await user.client.mutation(api.curius.confirmConnect, {
		visibility,
		sendNewSaves,
	});
	await importFinished(user);
}

export async function importFinished(user: TestUser): Promise<void> {
	const deadline = Date.now() + 20_000;
	while (Date.now() < deadline) {
		const status = await user.client.query(api.curius.getConnectionStatus, {});
		if (status.connected && status.lastImportStatus === "completed") return;
		await new Promise((resolve) => setTimeout(resolve, 250));
	}
	throw new Error("The Curius import didn't finish");
}

// ─── Browser side ───────────────────────────────────

/** Self-signed, made on first use so that no private key is committed. */
let certificate: { key: Buffer; cert: Buffer } | undefined;
function getCertificate() {
	if (!certificate) {
		const dir = mkdtempSync(join(tmpdir(), "gloss-curius-"));
		const key = join(dir, "key.pem");
		const cert = join(dir, "cert.pem");
		execFileSync(
			"openssl",
			`req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=curius.app -keyout ${key} -out ${cert}`.split(
				" "
			),
			{ stdio: "ignore" }
		);
		certificate = { key: readFileSync(key), cert: readFileSync(cert) };
		rmSync(dir, { recursive: true });
	}
	return certificate;
}

export class CuriusSite {
	/** The login handed out by the page's button. Must stay secret. */
	readonly session = `e2e-secret-${randomUUID()}`;
	/** Paths requested, in order. */
	readonly requests: string[] = [];

	private constructor(private readonly server: Server) {}

	static async start(): Promise<CuriusSite> {
		const server = createServer(getCertificate());
		const site = new CuriusSite(server);
		server.on("request", (request, response) => {
			request.resume();
			const path = request.url ?? "/";
			site.requests.push(path);
			response.setHeader("Content-Type", "text/html; charset=utf-8");
			if (path === "/sign-in") {
				response.setHeader(
					"Set-Cookie",
					`${SESSION_COOKIE}=${site.session}; Path=/; Max-Age=86400; Secure; HttpOnly; SameSite=Lax`
				);
			}
			response.end(PAGE);
		});
		await new Promise<void>((resolve) =>
			server.listen(0, "127.0.0.1", resolve)
		);
		return site;
	}

	async stop(): Promise<void> {
		this.server.closeAllConnections();
		await new Promise((resolve) => this.server.close(resolve));
	}

	/** Requests to Curius' API, which only Gloss's server may make. */
	get apiCalls(): string[] {
		return this.requests.filter((path) => path.startsWith("/trpc"));
	}

	/** Chromium flags that send curius.app here. */
	get browserArgs(): string[] {
		const { port } = this.server.address() as AddressInfo;
		const target = `127.0.0.1:${port}`;
		return [
			`--host-resolver-rules=MAP curius.app ${target}, MAP *.curius.app ${target}`,
			"--ignore-certificate-errors",
		];
	}
}

const PAGE = `<!doctype html>
<html lang="en">
	<head><meta charset="utf-8"><title>Curius stand-in</title></head>
	<body>
		<h1>Curius stand-in</h1>
		<form action="/sign-in" method="post"><button>Sign in to Curius</button></form>
	</body>
</html>`;
