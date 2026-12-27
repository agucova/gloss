/** @jsxImportSource react */
import type { HomeHost, Person } from "../types";

interface PersonNameProps {
	host: HomeHost;
	person: Person;
}

/** Someone still only on Curius has no profile here to link to. */
export function PersonName({ host, person }: PersonNameProps) {
	if (!person.username) return <b className="font-semibold">{person.name}</b>;
	return (
		<a
			className="font-semibold underline-offset-3 hover:underline"
			href={`${host.webUrl}/u/${person.username}`}
		>
			{person.name}
		</a>
	);
}
