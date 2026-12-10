/* eslint-disable no-script-url */
import { getSafeRedirectUrl } from './safeRedirectUrl';

describe('getSafeRedirectUrl', () => {
	it.each([
		['https://example.com/path?a=1', 'https://example.com/path?a=1'],
		['http://example.com/', 'http://example.com/'],
		['/relative/path', `${window.location.origin}/relative/path`],
		['//example.com/x', `${window.location.protocol}//example.com/x`],
		['chrome-extension://abc/cb.html', 'chrome-extension://abc/cb.html'],
		['myapp://callback?code=1', 'myapp://callback?code=1'],
		['com.acme.app:/done', 'com.acme.app:/done'],
		[
			'javascript%3Aalert(1)',
			new URL('javascript%3Aalert(1)', window.location.href).href
		]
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
		'VBScript:msgbox(1)',
		'\u0000javascript:alert(1)',
		'\u001fjavascript:alert(1)',
		'java\nscript:alert(1)',
		'jav\rascript:alert(1)',
		'file:///etc/passwd',
		'blob:https://example.com/abc',
		'https://user:pass@example.com/',
		'https://user@example.com/',
		'',
		'http://[garbage',
		undefined
	])('rejects %p', (input) => {
		expect(getSafeRedirectUrl(input)).toBeNull();
	});
});
