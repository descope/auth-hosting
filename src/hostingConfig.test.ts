import fs from 'fs';
import path from 'path';
import vercelConfig from '../vercel.json';

const caddyfile = fs.readFileSync(
	path.join(__dirname, '..', 'Caddyfile'),
	'utf8'
);

describe('hosting config', () => {
	it('sends only the origin as the referrer on every Vercel path', () => {
		expect(vercelConfig.headers).toContainEqual({
			source: '/(.*)',
			headers: [{ key: 'Referrer-Policy', value: 'strict-origin' }]
		});
	});

	it('sends only the origin as the referrer from Caddy', () => {
		expect(caddyfile).toMatch(/^\theader Referrer-Policy "strict-origin"$/m);
	});

	it.each(['request>uri', 'request>headers>Referer'])(
		'drops the query from %s in the Caddy logs',
		(field) => {
			expect(caddyfile).toContain(`\t${field} regexp "\\?.*" "?REDACTED"\n`);
		}
	);
});
