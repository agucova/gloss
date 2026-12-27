import { createFileRoute } from "@tanstack/react-router";

import { LibraryPage } from "@/components/library/library-page";
import { readLibrarySearch } from "@/lib/library-search";
import { requireSession } from "@/lib/require-session";

export const Route = createFileRoute("/library")({
	component: Library,
	validateSearch: readLibrarySearch,
	beforeLoad: requireSession,
	head: () => ({ meta: [{ title: "Library · Gloss" }] }),
});

function Library() {
	return <LibraryPage {...Route.useSearch()} />;
}
