import { createFileRoute } from "@tanstack/react-router";

import { LibraryPage } from "@/components/library/library-page";
import { requireSession } from "@/lib/require-session";

export const Route = createFileRoute("/library")({
	component: LibraryPage,
	beforeLoad: requireSession,
	head: () => ({ meta: [{ title: "Library · Gloss" }] }),
});
