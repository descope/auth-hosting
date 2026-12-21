// The flow web component removes sso_app_id from the URL and keeps the SSO
// params in this tab's sessionStorage. It uses the entry again only when
// restoreSsoQueryParams accepts it, and it keeps entries it rejects on a reload.
// This mirrors that check (@descope/web-component 4.8.4,
// src/lib/helpers/oidcSession.ts), so the page shows the app's favicon exactly
// when the flow resumes the app's login.
const MAX_AGE_MS = 10 * 60 * 1000;
const WITH_ERROR_REDIRECT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

const isPageReload = (): boolean => {
	try {
		const [nav] = (window.performance?.getEntriesByType?.('navigation') ??
			[]) as PerformanceNavigationTiming[];
		if (nav?.type !== 'reload' || !nav.name) return false;
		const loadedFrom = new URL(nav.name, window.location.href);
		return (
			loadedFrom.origin === window.location.origin &&
			loadedFrom.pathname === window.location.pathname &&
			loadedFrom.hash === window.location.hash
		);
	} catch (e) {
		return false;
	}
};

/** The SSO app id of the flow's stored entry, when the flow restores it. */
const readRestoredSsoAppId = (projectId: string, flowId: string): string => {
	if (!isPageReload()) return '';
	try {
		const { params, scope, ts } =
			JSON.parse(
				window.sessionStorage?.getItem(
					`dls_sso_query_params_${projectId}_${flowId}`
				) || 'null'
			) ?? {};
		const { origin, pathname, hash } = window.location;
		if (
			scope?.origin !== origin ||
			scope?.pathname !== pathname ||
			scope?.hash !== hash ||
			scope?.projectId !== projectId ||
			scope?.flowId !== flowId
		)
			return '';
		const maxAge =
			params?.oidcIdpStateId && params?.oidcErrorRedirectUri
				? WITH_ERROR_REDIRECT_MAX_AGE_MS
				: MAX_AGE_MS;
		if (!(Date.now() - Number(ts) < maxAge)) return '';
		return typeof params?.ssoAppId === 'string' ? params.ssoAppId : '';
	} catch (e) {
		return '';
	}
};

export default readRestoredSsoAppId;
