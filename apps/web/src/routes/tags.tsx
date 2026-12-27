import { createFileRoute } from "@tanstack/react-router";

import { TagsPage } from "@/components/library/tags-page";
import { requireSession } from "@/lib/require-session";

export const Route = createFileRoute("/tags")({
	component: TagsPage,
	beforeLoad: requireSession,
	head: () => ({ meta: [{ title: "Tags · Gloss" }] }),
});
