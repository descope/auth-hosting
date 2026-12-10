// One custom property declaration: `--name: value`. Captures the name and the value, which is a
// quoted string (that may hold escaped quotes, ; and }) or everything up to the next ; or }.
// e.g. `--a-b: 10px;` -> ['--a-b', '10px'], `--t: "x;y";` -> ['--t', '"x;y"']
const CSS_VAR_DECLARATION =
	/(--[a-zA-Z0-9-]+):\s*("(?:[^"\\]|\\[\s\S])*"|[^;}]*)/g;

/**
 * Reads every custom property whose name starts with `prefix` into `{ [name without prefix]: value }`.
 * Values are trimmed; a quoted value is kept whole, quotes included. A later declaration wins.
 */
const readCssVars = (css: string, prefix: string): Record<string, string> => {
	const vars: Record<string, string> = {};
	css.replace(CSS_VAR_DECLARATION, (match, name: string, value: string) => {
		if (name.startsWith(prefix) && name.length > prefix.length) {
			vars[name.slice(prefix.length)] = value.trim();
		}
		return match;
	});
	return vars;
};

// A whole value that is one double-quoted CSS string. Captures what is inside the quotes.
// e.g. `"a\"b"` -> 'a\"b', while `"a"b"` does not match (an unescaped quote inside)
const CSS_QUOTED_STRING = /^"((?:[^"\\]|\\[\s\S])*)"$/;
const MAX_CODE_POINT = 0x10ffff;

/**
 * Decodes a quoted CSS string literal, resolving `\XX ` hex escapes and `\x` escapes.
 * Any other value, including undefined, is returned unchanged.
 */
const fromCssString = (value?: string) => {
	const quoted = value?.match(CSS_QUOTED_STRING);
	if (!quoted) return value;
	return quoted[1].replace(
		// A hex escape (`\3b ` -> ';', one trailing space eaten) or an escaped character (`\"` -> '"')
		/\\([0-9a-fA-F]{1,6})\s?|\\([\s\S])/g,
		(_match, hex: string | undefined, ch: string | undefined) => {
			if (hex === undefined) return ch ?? '';
			const codePoint = parseInt(hex, 16);
			return codePoint > 0 && codePoint <= MAX_CODE_POINT
				? String.fromCodePoint(codePoint)
				: '�';
		}
	);
};

/** Returns the unquoted argument of `<name>: url(...)` in a CSS string, if that declaration is present. */
const readCssUrl = (css: string, name: string): string | undefined => {
	const at = css.indexOf(`${name}:`);
	if (at < 0) return undefined;
	return (
		css
			.slice(at + name.length + 1)
			// The url(...) right after the name: `: url("data:...")` -> `"data:..."`
			.match(/^\s*url\(([^)]+)\)/)?.[1]
			?.trim()
			// Drops one wrapping quote at each end: `"data:..."` -> `data:...`
			.replace(/^['"]|['"]$/g, '')
	);
};

// A var() to a palette color and nothing else, e.g. `var(--descope-colors-primary-main)`
const PALETTE_COLOR_REF = /^var\(--descope-colors-[a-z0-9-]+\)$/;

/** True when the value is a var() reference to one of the style's palette colors. */
const isPaletteColorRef = (value?: string) =>
	PALETTE_COLOR_REF.test(value ?? '');

// 3, 4, 6 or 8 hex digits with no #, e.g. `fff`, `a1b2c3`
const BARE_HEX_COLOR = /^[0-9A-Fa-f]{3,4}$|^[0-9A-Fa-f]{6}$|^[0-9A-Fa-f]{8}$/;

/**
 * Adds the missing # to a bare hex color (3, 4, 6 or 8 digits), so ?bg=ffffff works:
 * browsers never send a raw # in a query string, it starts the fragment.
 * Empty values become undefined; anything else is returned as is.
 */
const prefixBareHexColor = (value: string | null | undefined) => {
	if (!value) return undefined;
	const trimmed = value.trim();
	return BARE_HEX_COLOR.test(trimmed) ? `#${trimmed}` : value;
};

/**
 * Turns a size like "800px" or "50%" into a CSS length: px stays px, % becomes a share of the
 * dynamic viewport width or height. Returns undefined for anything else.
 */
const toViewportSize = (value: string, axis: 'width' | 'height') => {
	// A whole number and a px or % unit: `800px` -> ['800', 'px'], `50%` -> ['50', '%']
	const [match, amount, unit] = /^(\d+)(px|%)$/.exec(value) ?? [];
	if (!match) return undefined;
	const viewportUnit = axis === 'width' ? 'dvw' : 'dvh';
	return parseInt(amount, 10) + (unit === 'px' ? 'px' : viewportUnit);
};

const APP_FAVICON_SEGMENT = '{ssoAppId}/assets/favicon.ico';

/**
 * Builds the style JSON URL from the per-app favicon URL template: the style JSON sits beside the
 * app folder, so `{ssoAppId}/assets/favicon.ico` becomes `<styleId>.json`.
 * Undefined when the template lacks that segment or still has a placeholder after filling it.
 */
const styleJsonUrlFromFaviconTemplate = (
	faviconUrlTemplate: string,
	projectId: string,
	styleId: string
) => {
	if (!faviconUrlTemplate.includes(APP_FAVICON_SEGMENT)) return undefined;
	const url = faviconUrlTemplate
		.replace('{projectId}', projectId)
		.replace(APP_FAVICON_SEGMENT, `${encodeURIComponent(styleId)}.json`);
	return url.includes('{') ? undefined : url;
};

export {
	readCssVars,
	fromCssString,
	readCssUrl,
	isPaletteColorRef,
	prefixBareHexColor,
	toViewportSize,
	styleJsonUrlFromFaviconTemplate
};
