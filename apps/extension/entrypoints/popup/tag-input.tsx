import { For, Show, createMemo, createResource, createSignal } from "solid-js";

import { isErrorResponse, sendMessage } from "../../utils/messages";

const MAX_SUGGESTIONS = 4;

interface TagInputProps {
	tags: string[];
	disabled: boolean;
	onChange: (tags: string[]) => void;
}

export function TagInput(props: TagInputProps) {
	const [input, setInput] = createSignal("");
	const [allTags] = createResource(async () => {
		const response = await sendMessage({ type: "GET_USER_TAGS" });
		return isErrorResponse(response)
			? []
			: response.tags.filter((tag) => !tag.isSystem).map((tag) => tag.name);
	});

	const suggestions = createMemo(() => {
		const typed = input().trim().toLowerCase();
		if (!typed) return [];
		return (allTags() ?? [])
			.filter((name) => name.includes(typed) && !props.tags.includes(name))
			.slice(0, MAX_SUGGESTIONS);
	});

	function add(name: string) {
		const tag = name.trim().toLowerCase();
		setInput("");
		if (tag && !props.tags.includes(tag)) props.onChange([...props.tags, tag]);
	}

	return (
		<div class="mt-3">
			<div class="flex flex-wrap items-center gap-1.5">
				<For each={props.tags}>
					{(tag) => (
						<span class="inline-flex items-center gap-1 rounded-full bg-secondary py-1 pr-1.5 pl-2.5 text-xs text-foreground">
							{tag}
							<button
								aria-label={`Remove tag ${tag}`}
								class="cursor-pointer rounded-full px-1 leading-none text-muted-foreground hover:text-foreground"
								disabled={props.disabled}
								onClick={() =>
									props.onChange(props.tags.filter((name) => name !== tag))
								}
								type="button"
							>
								×
							</button>
						</span>
					)}
				</For>
				<input
					aria-label="Add a tag"
					autocomplete="off"
					class="min-w-24 flex-1 bg-transparent py-1 text-xs text-foreground outline-none placeholder:text-muted-foreground"
					maxLength={50}
					onInput={(event) => setInput(event.currentTarget.value)}
					onKeyDown={(event) => {
						if (event.key === "Enter" || event.key === ",") {
							event.preventDefault();
							add(input());
						}
					}}
					placeholder="Add a tag"
					type="text"
					value={input()}
				/>
			</div>
			<Show when={suggestions().length > 0}>
				<div class="mt-1.5 flex flex-wrap gap-1.5">
					<For each={suggestions()}>
						{(name) => (
							<button
								class="cursor-pointer rounded-full border border-border px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground"
								onClick={() => add(name)}
								type="button"
							>
								{name}
							</button>
						)}
					</For>
				</div>
			</Show>
		</div>
	);
}
