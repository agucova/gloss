/**
 * The email that carries a sign-in link. Styles are inline and the layout is a
 * table, because email clients drop most of anything else. Colors are the
 * light values of the design system (packages/dashboard/src/palette.css).
 */

const BG = "#faf8f2";
const INK = "#29251f";
const SOFT = "#696157";
const ACT = "#7a4b00";
const ON_PRESS = "#fffefa";
const RULE = "#e3ddcf";
const READ = "Literata, Georgia, 'Times New Roman', serif";
const UI =
	"'Instrument Sans', system-ui, -apple-system, 'Segoe UI', sans-serif";

const ENTITIES: Record<string, string> = {
	"&": "&amp;",
	"<": "&lt;",
	">": "&gt;",
	'"': "&quot;",
	"'": "&#39;",
};

function escapeHtml(text: string): string {
	return text.replace(/[&<>"']/g, (character) => ENTITIES[character] ?? "");
}

export function signInEmail(url: string): {
	subject: string;
	html: string;
	text: string;
} {
	const link = escapeHtml(url);
	return {
		subject: "Sign in to Gloss",
		text: `Sign in to Gloss

Open this link to sign in. It works for 10 minutes.

${url}

If you didn't ask for this, you can ignore it. Nobody can sign in without the link.
`,
		html: `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>Sign in to Gloss</title>
</head>
<body style="margin:0;padding:0;background:${BG};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BG};">
<tr><td align="center" style="padding:40px 20px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;text-align:left;">
<tr><td style="padding-bottom:28px;font:500 20px/1.2 ${READ};color:${INK};">Gloss</td></tr>
<tr><td>
<h1 style="margin:0 0 12px;font:500 28px/1.2 ${READ};color:${INK};">Sign in to Gloss</h1>
<p style="margin:0 0 24px;font:400 16px/1.5 ${UI};color:${INK};">Press the button to sign in. The link works for 10 minutes.</p>
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="background:${INK};border-radius:4px;">
<a href="${link}" style="display:inline-block;padding:12px 20px;font:500 16px/1.2 ${UI};color:${ON_PRESS};text-decoration:none;">Sign in</a>
</td></tr></table>
<p style="margin:24px 0 0;font:400 14px/1.5 ${UI};color:${SOFT};">If the button doesn't work, open this address:<br><a href="${link}" style="color:${ACT};word-break:break-all;">${link}</a></p>
</td></tr>
<tr><td style="padding-top:28px;"><p style="margin:0;padding-top:16px;border-top:1px solid ${RULE};font:400 14px/1.5 ${UI};color:${SOFT};">If you didn't ask for this, you can ignore it. Nobody can sign in without the link.</p></td></tr>
</table>
</td></tr>
</table>
</body>
</html>`,
	};
}
