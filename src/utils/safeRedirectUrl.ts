const ALLOWED_PROTOCOLS = new Set([
	'http:',
	'https:',
	'chrome-extension:',
	'safari-web-extension:',
	'moz-extension:'
]);

// Returns the resolved href only for allowlisted schemes, otherwise null
export const getSafeRedirectUrl = (value: unknown): string | null => {
	if (typeof value !== 'string' || !value) return null;
	try {
		const url = new URL(value, window.location.href);
		return ALLOWED_PROTOCOLS.has(url.protocol) ? url.href : null;
	} catch {
		return null;
	}
};
