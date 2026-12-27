import { createFileRoute } from "@tanstack/react-router";

import { ReadLaterPage } from "@/components/read-later/read-later-page";
import { requireSession } from "@/lib/require-session";

export const Route = createFileRoute("/read-later")({
	component: ReadLaterPage,
	beforeLoad: requireSession,
	head: () => ({ meta: [{ title: "Read later · Gloss" }] }),
});
