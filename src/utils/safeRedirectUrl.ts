// Same blocklist as the descope-js web component: custom app schemes
// (myapp://) stay allowed for mobile deep links
const UNSAFE_PROTOCOLS = new Set([
	// eslint-disable-next-line no-script-url
	'javascript:',
	'data:',
	'vbscript:',
	'file:',
	'blob:'
]);

// Returns the parsed href, or null for unsafe schemes and embedded credentials
export const getSafeRedirectUrl = (value: unknown): string | null => {
	if (typeof value !== 'string' || !value) return null;
	try {
		const url = new URL(value, window.location.href);
		if (UNSAFE_PROTOCOLS.has(url.protocol) || url.username || url.password) {
			return null;
		}
		return url.href;
	} catch {
		return null;
	}
};
