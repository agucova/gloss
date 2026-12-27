/** @jsxImportSource react */
interface LogoProps {
	className?: string;
	/** Show full "Gloss" text or just the "|G" mark */
	variant?: "full" | "mark";
}

export function Logo({ className, variant = "full" }: LogoProps) {
	if (variant === "mark") {
		return (
			<svg
				className={className}
				fill="none"
				role="img"
				viewBox="0 0 512 512"
				xmlns="http://www.w3.org/2000/svg"
			>
				<title>Gloss</title>
				<g transform="translate(140 400) scale(0.4 -0.4)">
					<path
						d="M401 623C489 623 563 583 586 497H721C700 646 571 743 404 743C184 743 39 585 39 363C39 138 182 -11 387 -11C486 -11 569 28 609 84L617 0H725V411H385V298H606V295C606 178 529 108 402 108C267 108 173 197 173 360C173 518 256 623 401 623Z"
						fill="currentColor"
					/>
				</g>
				<path d="M80 56L80 456" stroke="currentColor" strokeWidth="40" />
			</svg>
		);
	}

	return (
		<svg
			className={className}
			fill="none"
			role="img"
			viewBox="0 0 839 360"
			xmlns="http://www.w3.org/2000/svg"
		>
			<title>Gloss</title>
			<text
				fill="currentColor"
				fontFamily="Literata, Georgia, serif"
				fontSize="236.983"
				fontWeight="500"
				letterSpacing="-0.02em"
				xmlSpace="preserve"
			>
				<tspan x="146" y="291.239">
					Gloss
				</tspan>
			</text>
			<path d="M87 40L87 312" stroke="currentColor" strokeWidth="20" />
		</svg>
	);
}
