/* eslint-disable no-script-url */
import { getSafeRedirectUrl } from './safeRedirectUrl';

describe('getSafeRedirectUrl', () => {
	it.each([
		['https://example.com/path?a=1', 'https://example.com/path?a=1'],
		['http://example.com/', 'http://example.com/'],
		['/relative/path', `${window.location.origin}/relative/path`]
	])('allows %s', (input, expected) => {
		expect(getSafeRedirectUrl(input)).toBe(expected);
	});

	it.each([
		'javascript:alert(1)',
		'JaVaScRiPt:alert(1)',
		' javascript:alert(1)',
		'\tjavascript:alert(1)',
		'\njavascript:alert(1)',
		'java\tscript:alert(1)',
		'data:text/html,<p>x</p>',
		'vbscript:msgbox(1)',
		'',
		'http://[garbage',
		undefined
	])('rejects %p', (input) => {
		expect(getSafeRedirectUrl(input)).toBeNull();
	});
});
