/* eslint-disable no-script-url */
import { getSafeRedirectUrl } from './safeRedirectUrl';

describe('getSafeRedirectUrl', () => {
	it.each([
		['https://example.com/path?a=1', 'https://example.com/path?a=1'],
		['http://example.com/', 'http://example.com/'],
		['/relative/path', `${window.location.origin}/relative/path`],
		['chrome-extension://abc/cb.html', 'chrome-extension://abc/cb.html'],
		[
			'safari-web-extension://abc/cb.html',
			'safari-web-extension://abc/cb.html'
		],
		['moz-extension://abc/cb.html', 'moz-extension://abc/cb.html']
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
		'DATA:text/html,<p>x</p>',
		'vbscript:msgbox(1)',
		'blob:https://example.com/abc',
		'chrome://settings',
		'',
		'http://[garbage',
		undefined
	])('rejects %p', (input) => {
		expect(getSafeRedirectUrl(input)).toBeNull();
	});
});
