import { logger } from './logger';

type ThemeFlavor = 'light' | 'dark';

const isFaviconUrlSecure = (url: string) => {
	try {
		const parsedUrl = new URL(url);
		const isSecure = parsedUrl.protocol === 'https:';
		logger.log('Favicon URL security check:', {
			url,
			protocol: parsedUrl.protocol,
			hostname: parsedUrl.hostname,
			isSecure
		});
		return isSecure;
	} catch (error) {
		logger.error('Error checking favicon URL security:', error);
		return false;
	}
};

const fetchOk = async (url: string) => {
	try {
		const response = await fetch(url);
		return !!response?.ok;
	} catch (error) {
		logger.error('Error fetching favicon:', error);
		return false;
	}
};

const fetchJson = async (url: string): Promise<unknown> => {
	try {
		const response = await fetch(url);
		if (!response?.ok) return undefined;
		return await response.json();
	} catch (error) {
		logger.error('Error fetching style JSON:', error);
		return undefined;
	}
};

// A flow renders in light or dark. Mirror the web-component: an explicit theme wins,
// otherwise follow the OS preference. Anything else (e.g. "os") resolves the same way.
const resolveThemeFlavor = (theme?: string | null): ThemeFlavor => {
	if (theme === 'light' || theme === 'dark') return theme;
	return window.matchMedia?.('(prefers-color-scheme: dark)')?.matches
		? 'dark'
		: 'light';
};

// Style favicons are stored on the style's logo component, per flavor, each in its own slot:
// federated-app logins and hosted flow pages, both distinct from the admin portal favicon
// (--descope-favicon-url). The published style JSON keeps a slot either as a CSS variable
// inside the rendered component host (`<key>:url(<dataURI>)`) or as the raw logo key; read
// both so the parse survives either shape.
const FED_APPS_FAVICON_KEY = '--descope-fed-apps-favicon-url';
const FLOW_HOSTING_FAVICON_KEY = '--descope-flow-hosting-favicon-url';

const faviconForFlavor = (
	style: unknown,
	flavor: ThemeFlavor,
	key: string
): string | undefined => {
	const components = (
		style as Record<string, { components?: Record<string, any> }>
	)?.[flavor]?.components;
	if (!components) return undefined;

	const host = components['descope-logo']?.host;
	const keyAt = typeof host === 'string' ? host.indexOf(`${key}:`) : -1;
	const fromHost =
		keyAt < 0
			? undefined
			: host
					.slice(keyAt + key.length + 1)
					.match(/^\s*url\(([^)]+)\)/)?.[1]
					?.trim()
					.replace(/^['"]|['"]$/g, '');
	const fromRaw = components.logo?.[key];

	const favicon = fromHost || fromRaw;
	return typeof favicon === 'string' && favicon.startsWith('data:')
		? favicon
		: undefined;
};

// Falls back to the light flavor when the wanted one has no favicon.
const extractStyleFavicon = (
	style: unknown,
	flavor: ThemeFlavor,
	key: string
) =>
	faviconForFlavor(style, flavor, key) ?? faviconForFlavor(style, 'light', key);

// The style JSON sits beside the per-app favicon: same base, the app segment replaced by
// "<styleId>.json". Undefined when the template does not have that shape or is not https.
const styleJsonUrl = (
	faviconUrlTemplate: string,
	projectId: string,
	styleId: string
) => {
	const url = faviconUrlTemplate
		.replace('{projectId}', projectId)
		.replace(
			'{ssoAppId}/assets/favicon.ico',
			`${encodeURIComponent(styleId)}.json`
		);
	return !url.includes('{') && isFaviconUrlSecure(url) ? url : undefined;
};

const pick = (href: string, source: string) => {
	logger.log('Favicon source:', source);
	return href;
};

// resolveFaviconUrl picks the favicon a fed-app login shows, in priority order:
//   1. app           - the app's own favicon object. In dark theme its dark variant
//                      (favicon-dark.ico) wins; a light theme never shows the dark one.
//   2. style-json   - the favicon set on the flow style, read per theme flavor
//                      (light/dark) from the published style JSON. Theme-aware, so a
//                      style can carry a different favicon for light and dark.
//   3. default       - the built-in Descope icon
const resolveFaviconUrl = async ({
	perAppUrl,
	projectId,
	styleId,
	themeFlavor,
	faviconUrlTemplate,
	defaultFaviconUrl
}: {
	perAppUrl: string;
	projectId: string;
	styleId: string;
	themeFlavor: ThemeFlavor;
	faviconUrlTemplate: string;
	defaultFaviconUrl: string;
}): Promise<string> => {
	const darkAppUrl = perAppUrl.replace(/favicon\.ico$/, 'favicon-dark.ico');
	if (
		themeFlavor === 'dark' &&
		darkAppUrl !== perAppUrl &&
		(await fetchOk(darkAppUrl))
	) {
		return pick(new URL(darkAppUrl).href, 'app-dark');
	}

	if (await fetchOk(perAppUrl)) {
		return pick(new URL(perAppUrl).href, 'app');
	}

	// A named style carries its own favicon per flavor
	const styleUrl =
		styleId && styleJsonUrl(faviconUrlTemplate, projectId, styleId);
	if (styleUrl) {
		const favicon = extractStyleFavicon(
			await fetchJson(styleUrl),
			themeFlavor,
			FED_APPS_FAVICON_KEY
		);
		if (favicon) return pick(favicon, 'style-json');
	}

	return pick(new URL(defaultFaviconUrl).href, 'default');
};

/** The favicon of a hosted flow page opened without an app: the style's flow hosting favicon, else the default. */
const resolveFlowHostingFavicon = async ({
	projectId,
	styleId,
	themeFlavor,
	faviconUrlTemplate,
	defaultFaviconUrl
}: {
	projectId: string;
	styleId: string;
	themeFlavor: ThemeFlavor;
	faviconUrlTemplate: string;
	defaultFaviconUrl: string;
}): Promise<string> => {
	const styleUrl = styleJsonUrl(
		faviconUrlTemplate,
		projectId,
		styleId || 'theme'
	);
	if (styleUrl) {
		const favicon = extractStyleFavicon(
			await fetchJson(styleUrl),
			themeFlavor,
			FLOW_HOSTING_FAVICON_KEY
		);
		if (favicon) return pick(favicon, 'flow-hosting-style');
	}
	return pick(new URL(defaultFaviconUrl).href, 'default');
};

export {
	isFaviconUrlSecure,
	resolveThemeFlavor,
	resolveFaviconUrl,
	resolveFlowHostingFavicon
};
export type { ThemeFlavor };
