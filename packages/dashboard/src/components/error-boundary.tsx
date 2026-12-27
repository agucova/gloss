/** @jsxImportSource react */
import { Component, type ReactNode } from "react";

interface ErrorBoundaryProps {
	/** What couldn't be done, as a sentence. */
	message: string;
	/** Tries again when this changes. */
	resetOn?: string;
	children: ReactNode;
}

/** Convex reports a failed query by throwing while rendering. */
export class ErrorBoundary extends Component<
	ErrorBoundaryProps,
	{ failed: boolean; resetOn?: string }
> {
	override state = { failed: false, resetOn: this.props.resetOn };

	static getDerivedStateFromError() {
		return { failed: true };
	}

	static getDerivedStateFromProps(
		{ resetOn }: ErrorBoundaryProps,
		state: { resetOn?: string }
	) {
		return state.resetOn === resetOn ? null : { failed: false, resetOn };
	}

	override render() {
		if (!this.state.failed) return this.props.children;
		return (
			<div className="py-8" role="alert">
				<p>{this.props.message}</p>
				<button
					className="g-button mt-4"
					onClick={() => this.setState({ failed: false })}
					type="button"
				>
					Try again
				</button>
			</div>
		);
	}
}
