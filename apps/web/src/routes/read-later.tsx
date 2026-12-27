import { createFileRoute } from "@tanstack/react-router";

import { ReadLaterPage } from "@/components/read-later/read-later-page";
import { readReadLaterSearch } from "@/lib/library-search";
import { requireSession } from "@/lib/require-session";

export const Route = createFileRoute("/read-later")({
	component: ReadLater,
	validateSearch: readReadLaterSearch,
	beforeLoad: requireSession,
	head: () => ({ meta: [{ title: "To read · Gloss" }] }),
});

function ReadLater() {
	return <ReadLaterPage {...Route.useSearch()} />;
}
