import readRestoredSsoAppId from './restoredSsoAppId';

const projectId = 'P1234567890123456789012345678901';
const flowId = 'sign-up-or-in';
const key = `dls_sso_query_params_${projectId}_${flowId}`;
const MINUTE = 60 * 1000;

// jsdom has no navigation timing entries
const navigation = (type: string, name = window.location.href) =>
	Object.defineProperty(window.performance, 'getEntriesByType', {
		value: () => [{ type, name }],
		configurable: true
	});

const store = (entry: Record<string, unknown>) =>
	sessionStorage.setItem(
		key,
		JSON.stringify({
			params: { ssoAppId: 'app1' },
			scope: {
				origin: window.location.origin,
				pathname: window.location.pathname,
				hash: window.location.hash,
				projectId,
				flowId
			},
			ts: Date.now(),
			...entry
		})
	);

describe('readRestoredSsoAppId', () => {
	afterEach(() => {
		Reflect.deleteProperty(window.performance, 'getEntriesByType');
		sessionStorage.clear();
	});

	it('returns the app id on a reload of the same page', () => {
		navigation('reload');
		store({});
		expect(readRestoredSsoAppId(projectId, flowId)).toBe('app1');
	});

	it.each([
		['a navigation', () => navigation('navigate')],
		['a reload of another page', () => navigation('reload', '/other')],
		['no navigation entry', () => undefined]
	])('ignores the entry on %s', (_, setNavigation) => {
		setNavigation();
		store({});
		expect(readRestoredSsoAppId(projectId, flowId)).toBe('');
	});

	it.each(['origin', 'pathname', 'hash', 'projectId', 'flowId'])(
		'ignores an entry stored for another %s',
		(field) => {
			navigation('reload');
			store({
				scope: {
					origin: window.location.origin,
					pathname: window.location.pathname,
					hash: window.location.hash,
					projectId,
					flowId,
					[field]: 'other'
				}
			});
			expect(readRestoredSsoAppId(projectId, flowId)).toBe('');
		}
	);

	it.each([
		['9 minutes old', {}, 9 * MINUTE, 'app1'],
		['10 minutes old', {}, 10 * MINUTE, ''],
		[
			'23 hours old with an OIDC error redirect',
			{ oidcIdpStateId: 's', oidcErrorRedirectUri: 'https://app' },
			23 * 60 * MINUTE,
			'app1'
		],
		[
			'a day old with an OIDC error redirect',
			{ oidcIdpStateId: 's', oidcErrorRedirectUri: 'https://app' },
			24 * 60 * MINUTE,
			''
		],
		[
			'11 minutes old with an error redirect but no OIDC state',
			{ oidcErrorRedirectUri: 'https://app' },
			11 * MINUTE,
			''
		]
	])('handles an entry %s', (_, params, age, expected) => {
		navigation('reload');
		store({ params: { ssoAppId: 'app1', ...params }, ts: Date.now() - age });
		expect(readRestoredSsoAppId(projectId, flowId)).toBe(expected);
	});

	it('ignores an entry without a timestamp', () => {
		navigation('reload');
		store({ ts: undefined });
		expect(readRestoredSsoAppId(projectId, flowId)).toBe('');
	});

	it('returns nothing for a missing or broken entry', () => {
		navigation('reload');
		expect(readRestoredSsoAppId(projectId, flowId)).toBe('');
		sessionStorage.setItem(key, '{');
		expect(readRestoredSsoAppId(projectId, flowId)).toBe('');
	});
});
