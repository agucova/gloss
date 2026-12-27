import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { PaperShell } from "@/components/landing/paper-shell";
import { LEAD, TEXT_LINK, TITLE } from "@/components/page";

interface LegalPageProps {
	title: string;
	lead?: string;
	/** Markdown body (no top-level h1; use `title` instead). */
	content: string;
}

export function LegalPage({ title, lead, content }: LegalPageProps) {
	return (
		<PaperShell>
			<header className="pb-6">
				<h1 className={TITLE}>{title}</h1>
				{lead && <p className={`mt-3 ${LEAD}`}>{lead}</p>}
			</header>

			<article>
				<Markdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
					{content}
				</Markdown>
			</article>
		</PaperShell>
	);
}

const markdownComponents = {
	h1: ({ children }: { children?: React.ReactNode }) => (
		<h2 className="mt-12 mb-3 font-display text-[1.375rem] leading-[1.28] font-medium text-balance">
			{children}
		</h2>
	),
	h2: ({ children }: { children?: React.ReactNode }) => (
		<h2 className="mt-12 mb-3 font-display text-[1.375rem] leading-[1.28] font-medium text-balance">
			{children}
		</h2>
	),
	h3: ({ children }: { children?: React.ReactNode }) => (
		<h3 className="mt-8 mb-2 text-base font-semibold">{children}</h3>
	),
	h4: ({ children }: { children?: React.ReactNode }) => (
		<h4 className="mt-6 mb-2 text-body font-semibold">{children}</h4>
	),
	p: ({ children }: { children?: React.ReactNode }) => (
		<p className="my-3.5 text-base leading-[1.65]">{children}</p>
	),
	strong: ({ children }: { children?: React.ReactNode }) => (
		<strong className="font-semibold">{children}</strong>
	),
	em: ({ children }: { children?: React.ReactNode }) => (
		<em className="font-display italic">{children}</em>
	),
	ul: ({ children }: { children?: React.ReactNode }) => (
		<ul className="my-4 list-disc space-y-2 pl-5 text-base leading-[1.6] marker:text-soft">
			{children}
		</ul>
	),
	ol: ({ children }: { children?: React.ReactNode }) => (
		<ol className="my-4 list-decimal space-y-2 pl-6 text-base leading-[1.6] marker:text-soft">
			{children}
		</ol>
	),
	li: ({ children }: { children?: React.ReactNode }) => (
		<li className="pl-1">{children}</li>
	),
	a: ({ children, href }: { children?: React.ReactNode; href?: string }) => {
		const isExternal =
			href?.startsWith("http") || href?.startsWith("mailto:") || false;
		return (
			<a
				href={href}
				{...(isExternal
					? { target: "_blank", rel: "noopener noreferrer" }
					: {})}
				className={`wrap-anywhere ${TEXT_LINK}`}
			>
				{children}
			</a>
		);
	},
	blockquote: ({ children }: { children?: React.ReactNode }) => (
		<blockquote className="my-6 rounded-lg bg-wash px-5 py-1">
			{children}
		</blockquote>
	),
	hr: () => <hr className="my-10 border-0 border-t border-rule" />,
	code: ({ children }: { children?: React.ReactNode }) => (
		<code className="rounded-sm bg-wash px-1.5 py-0.5 font-mono text-[0.88em] text-ink">
			{children}
		</code>
	),
	table: ({ children }: { children?: React.ReactNode }) => (
		<div className="my-8 overflow-x-auto">
			<table className="w-full border-collapse text-left text-body">
				{children}
			</table>
		</div>
	),
	thead: ({ children }: { children?: React.ReactNode }) => (
		<thead className="border-b border-rule">{children}</thead>
	),
	tbody: ({ children }: { children?: React.ReactNode }) => (
		<tbody className="divide-y divide-rule">{children}</tbody>
	),
	tr: ({ children }: { children?: React.ReactNode }) => <tr>{children}</tr>,
	th: ({ children }: { children?: React.ReactNode }) => (
		<th className="px-3 py-3 text-meta font-semibold">{children}</th>
	),
	td: ({ children }: { children?: React.ReactNode }) => (
		<td className="px-3 py-3 align-top">{children}</td>
	),
};
