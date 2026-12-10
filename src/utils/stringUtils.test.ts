import {
	fromCssString,
	isPaletteColorRef,
	prefixBareHexColor,
	readCssUrl,
	readCssVars,
	styleJsonUrlFromFaviconTemplate,
	toViewportSize
} from './stringUtils';

describe('readCssVars', () => {
	const prefix = '--descope-flow-hosting-';

	it('reads the vars with the prefix, without the prefix in the name', () => {
		const css = `[data-theme=light]{--descope-colors-primary-main:#111;${prefix}background-color:red;${prefix}container-width: 500px }`;
		expect(readCssVars(css, prefix)).toEqual({
			'background-color': 'red',
			'container-width': '500px'
		});
	});

	it('keeps a quoted value whole, even with ; } and escaped quotes inside', () => {
		const css = `${prefix}title:"a;b}c\\"d";${prefix}container-height:10px`;
		expect(readCssVars(css, prefix)).toEqual({
			title: '"a;b}c\\"d"',
			'container-height': '10px'
		});
	});

	it('lets a later declaration win', () => {
		expect(
			readCssVars(`${prefix}title:"a";${prefix}title:"b"`, prefix)
		).toEqual({ title: '"b"' });
	});

	it('reads a declaration at the end of the CSS with no terminator', () => {
		expect(readCssVars(`${prefix}container-shadow:md`, prefix)).toEqual({
			'container-shadow': 'md'
		});
	});

	it('returns an empty object when no var has the prefix', () => {
		expect(readCssVars('[data-theme=light]{--descope-x:1}', prefix)).toEqual(
			{}
		);
		expect(readCssVars('', prefix)).toEqual({});
	});

	it('ignores vars that only contain the prefix after another name', () => {
		expect(
			readCssVars(`--x${prefix}title:"a";${prefix}title:"b"`, prefix)
		).toEqual({
			title: '"b"'
		});
	});

	it('ignores a var named exactly the prefix', () => {
		expect(readCssVars(`${prefix.slice(0, -1)}:1;${prefix}:2`, prefix)).toEqual(
			{}
		);
	});
});

describe('fromCssString', () => {
	it.each([
		['"Acme"', 'Acme'],
		['""', ''],
		['"A\\3b B\\7d C\\22 D"', 'A;B}C"D'],
		['"\\3c /style\\3e "', '</style>'],
		['"line\\a break"', 'line\nbreak'],
		['"\\1f600 "', '\u{1f600}'],
		['"a\\"b\\\\c"', 'a"b\\c'],
		['"\\41 \\42"', 'AB']
	])('decodes %j', (encoded, decoded) => {
		expect(fromCssString(encoded)).toBe(decoded);
	});

	it.each([['"a\\110000 b"'], ['"a\\0 b"']])(
		'replaces the out of range escape in %j',
		(encoded) => {
			expect(fromCssString(encoded)).toBe('a�b');
		}
	);

	it.each([
		[undefined],
		['plain'],
		['"unterminated'],
		['"a"b"'],
		["'single'"],
		['red']
	])('returns %j unchanged', (value) => {
		expect(fromCssString(value)).toBe(value);
	});
});

describe('readCssUrl', () => {
	const name = '--descope-flow-hosting-favicon-url';

	it.each([
		[`${name}:url(data:image/png;base64,AAA)`],
		[`${name}: url( data:image/png;base64,AAA )`],
		[`${name}:url("data:image/png;base64,AAA")`],
		[`${name}:url('data:image/png;base64,AAA')`],
		[`width:10px;${name}:url(data:image/png;base64,AAA);height:5px`]
	])('reads the url from %j', (css) => {
		expect(readCssUrl(css, name)).toBe('data:image/png;base64,AAA');
	});

	it.each([
		['width:10px'],
		[`${name}:none`],
		[`${name}:"data:image/png;base64,AAA"`],
		['']
	])('returns undefined for %j', (css) => {
		expect(readCssUrl(css, name)).toBeUndefined();
	});
});

describe('isPaletteColorRef', () => {
	it.each([
		['var(--descope-colors-primary-main)', true],
		['var(--descope-colors-surface-light2)', true],
		['var(--descope-colors-primary-main), red', false],
		['var(--descope-shadow-wide-md)', false],
		['var(--descope-colors-)', false],
		['#fff', false],
		[undefined, false]
	])('%j -> %j', (value, expected) => {
		expect(isPaletteColorRef(value)).toBe(expected);
	});
});

describe('prefixBareHexColor', () => {
	it.each([
		['fff', '#fff'],
		['ffff', '#ffff'],
		['A1B2C3', '#A1B2C3'],
		['a1b2c3d4', '#a1b2c3d4'],
		[' fff ', '#fff']
	])('adds the # to %j', (value, expected) => {
		expect(prefixBareHexColor(value)).toBe(expected);
	});

	it.each([
		['#fff'],
		['ff'],
		['fffff'],
		['fffffff'],
		['ggg'],
		['red'],
		['https://example.com/bg.png']
	])('returns %j unchanged', (value) => {
		expect(prefixBareHexColor(value)).toBe(value);
	});

	it.each([[null], [undefined], ['']])('returns undefined for %j', (value) => {
		expect(prefixBareHexColor(value)).toBeUndefined();
	});
});

describe('toViewportSize', () => {
	it.each([
		['800px', 'width', '800px'],
		['800px', 'height', '800px'],
		['50%', 'width', '50dvw'],
		['50%', 'height', '50dvh'],
		['007px', 'width', '7px'],
		['0%', 'height', '0dvh']
	] as const)('%j on %s -> %j', (value, axis, expected) => {
		expect(toViewportSize(value, axis)).toBe(expected);
	});

	it.each([
		['800'],
		['8.5px'],
		['-5px'],
		['10em'],
		[' 10px'],
		['10px;color:red'],
		['']
	])('rejects %j', (value) => {
		expect(toViewportSize(value, 'width')).toBeUndefined();
	});
});

describe('styleJsonUrlFromFaviconTemplate', () => {
	const template =
		'https://static.descope.com/pages/{projectId}/v2-beta/{ssoAppId}/assets/favicon.ico';

	it('swaps the app favicon segment for the style JSON', () => {
		expect(styleJsonUrlFromFaviconTemplate(template, 'P1', 'brand')).toBe(
			'https://static.descope.com/pages/P1/v2-beta/brand.json'
		);
	});

	it('encodes the style id', () => {
		expect(styleJsonUrlFromFaviconTemplate(template, 'P1', 'a/b c')).toBe(
			'https://static.descope.com/pages/P1/v2-beta/a%2Fb%20c.json'
		);
	});

	it.each([
		['https://static.descope.com/favicon.ico'],
		['https://static.descope.com/{projectId}/{ssoAppId}/favicon.png'],
		['https://static.descope.com/{tenant}/{ssoAppId}/assets/favicon.ico'],
		['']
	])('returns undefined for the template %j', (value) => {
		expect(
			styleJsonUrlFromFaviconTemplate(value, 'P1', 'brand')
		).toBeUndefined();
	});
});
