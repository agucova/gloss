/**
 * Solid makes elements by setting `innerHTML` on a template. A page served as
 * XHTML parses that as XML, which has no unclosed tags, so it throws. There,
 * templates come from an HTML document of our own instead, and the elements
 * move to the page when they are inserted.
 *
 * The page doesn't notice: scripts of extensions see their own `document`.
 */
export function allowTemplates(): void {
	if (document.contentType === "text/html") return;
	const parser = document.implementation.createHTMLDocument("");
	const createElement = Document.prototype.createElement;
	document.createElement = (name: string, options?: ElementCreationOptions) =>
		createElement.call(name === "template" ? parser : document, name, options);
}
