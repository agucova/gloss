/** @jsxImportSource react */
import type { useMessage } from "../hooks/use-message";

type MessageBarProps = Omit<ReturnType<typeof useMessage>, "say">;

export function MessageBar({ message, close, setIsHeld }: MessageBarProps) {
	return (
		<div className="pointer-events-none fixed inset-x-5 bottom-5 z-40 flex justify-center">
			{/* Always there, or screen readers miss the first message. */}
			{/* Pointing at it only stops the timer. */}
			{/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
			<output
				onBlur={() => setIsHeld(false)}
				onFocus={() => setIsHeld(true)}
				onMouseEnter={() => setIsHeld(true)}
				onMouseLeave={() => setIsHeld(false)}
			>
				{message && (
					<span className="g-message pointer-events-auto flex min-h-11 items-center gap-4">
						{message.text}
						{message.undo && (
							<button
								className="g-text-button min-h-8 pointer-coarse:min-h-11"
								onClick={() => {
									message.undo?.();
									close();
								}}
								type="button"
							>
								Undo
							</button>
						)}
					</span>
				)}
			</output>
		</div>
	);
}
