// Returns the resolved href only for http(s) URLs, otherwise null
export const getSafeRedirectUrl = (value: unknown): string | null => {
	if (typeof value !== 'string' || !value) return null;
	try {
		const url = new URL(value, window.location.href);
		return url.protocol === 'http:' || url.protocol === 'https:'
			? url.href
			: null;
	} catch {
		return null;
	}
};
