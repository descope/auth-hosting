import { AuthProvider, Descope } from '@descope/react-sdk';
import { FlowJWTResponse } from '@descope/web-component';
import clsx from 'clsx';
import React, {
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
	CSSProperties
} from 'react';
import './App.css';
import Done from './components/Done';
import Welcome from './components/Welcome';
import FlowGate from './components/FlowGate';
import useOidcMfa from './hooks/useOidcMfa';
import useClearPrePaintBg from './hooks/useClearPrePaintBg';
import { env } from './env';
import { logger } from './utils/logger';
import { getSafeRedirectUrl } from './utils/safeRedirectUrl';
import { prefixBareHexColor, toViewportSize } from './utils/stringUtils';
import {
	getFormParams,
	isNoSessionError,
	reportWidgetFlowFinished,
	reportWidgetFlowUnauthenticated
} from './utils/widgetPopup';
import {
	resolveFedAppFaviconUrl,
	flowHostingFaviconFromStyle,
	applyFavicon,
	resolveThemeFlavor
} from './utils/favicon';
import {
	fetchStyleJsons,
	readFlowHostingStyle,
	FlowHostingStyle,
	shadowCss
} from './utils/flowHostingStyle';
import { addAuthHostingHeader } from './shared/authHostingHeader';
import { projectRegex } from './shared/projectRegex';
import { getOriginWithBasePath } from './shared/basePath';
import readRestoredSsoAppId from './utils/restoredSsoAppId';

const ssoAppRegex = /^[a-zA-Z0-9\-_]{1,30}$/;

/// Parse the width & height options allowing amounts like "50%" or "800px"
const getSizingValue = ({
	urlValue,
	key,
	styleValue,
	envVar
}: {
	urlValue: string | null;
	key: 'width' | 'height';
	styleValue?: string;
	envVar: string;
}) => {
	const value = styleValue ?? urlValue ?? env[envVar];
	if (value === undefined) return undefined;

	const size = toViewportSize(value, key);
	if (size === undefined) {
		// eslint-disable-next-line no-console
		console.error(`'${key}' is set to invalid value ${JSON.stringify(value)}`);
	}
	return size;
};

const getClientParams = (urlParams: URLSearchParams) => {
	// Build an array of [key,value] pairs and filter those starting with the prefix.
	const clientParams: { [key: string]: string } = {};
	Array.from(urlParams.entries()).forEach(([key, value]) => {
		if (key.startsWith('client.')) {
			clientParams[key.replace('client.', '')] = value;
		}
	});
	return Object.keys(clientParams).length > 0 ? clientParams : undefined;
};

const App = () => {
	let baseUrl = env.REACT_APP_DESCOPE_BASE_URL;
	const defaultFaviconUrl =
		env.REACT_APP_DEFAULT_FAVICON_URL || env.DEFAULT_FAVICON_URL || '';
	const faviconUrlTemplate =
		env.REACT_APP_FAVICON_URL_TEMPLATE || env.REACT_APP_FAVICON_URL || '';

	// Force origin base URL
	if (env.REACT_APP_USE_ORIGIN_BASE_URL === 'true')
		baseUrl = getOriginWithBasePath();

	let projectId = '';

	// first, take project id from env
	const envProjectId = projectRegex.exec(env.DESCOPE_PROJECT_ID ?? '')?.[0];

	// If exists in URI use it, otherwise use env
	const pathnameProjectId = projectRegex.exec(
		window.location.pathname?.split('/').pop() || ''
	)?.[0];
	projectId = pathnameProjectId ?? envProjectId ?? '';

	useOidcMfa();

	const urlParams = useMemo(
		() => new URLSearchParams(window.location.search),
		[]
	);

	let ssoAppId = urlParams.get('sso_app_id') || '';
	ssoAppId = ssoAppRegex.exec(ssoAppId)?.[0] || '';
	const [storedSsoAppId, setStoredSsoAppId] = useState('');
	const fedAppId = ssoAppId || storedSsoAppId;

	const styleId = urlParams.get('style') || env.DESCOPE_STYLE_ID;

	const flavor = resolveThemeFlavor(
		urlParams.get('theme') || env.DESCOPE_FLOW_THEME
	);

	// Settings from the style fill in for any URL param that is not set
	const [styleJsons, setStyleJsons] = useState<unknown[]>([]);
	const styleJson = styleJsons[0];
	const [styleLoaded, setStyleLoaded] = useState(false);
	useClearPrePaintBg(styleLoaded);
	useEffect(() => {
		let active = true;
		fetchStyleJsons({ projectId, styleId })
			.then((jsons) => {
				if (!active) return;
				setStyleJsons(jsons);
				setStyleLoaded(true);
			})
			.catch((e) => logger.error('Error loading the style:', e));
		return () => {
			active = false;
		};
	}, [projectId, styleId]);

	const hostingStyle = useMemo<FlowHostingStyle | undefined>(
		() => readFlowHostingStyle(styleJsons, flavor),
		[styleJsons, flavor]
	);

	useEffect(() => {
		if (!styleLoaded || !defaultFaviconUrl) return undefined;
		let active = true;
		(async () => {
			const favicon = fedAppId
				? await resolveFedAppFaviconUrl({
						perAppUrl: faviconUrlTemplate
							.replace('{projectId}', projectId)
							.replace('{ssoAppId}', fedAppId),
						styleJson,
						themeFlavor: flavor,
						defaultFaviconUrl
					})
				: flowHostingFaviconFromStyle(styleJson, flavor) || defaultFaviconUrl;
			if (active) applyFavicon(favicon);
		})().catch((e) => logger.error('Error setting the favicon:', e));
		return () => {
			active = false;
		};
	}, [
		styleLoaded,
		styleJson,
		fedAppId,
		flavor,
		faviconUrlTemplate,
		defaultFaviconUrl,
		projectId
	]);

	// Palette colors and shadow sizes resolve against the style's own CSS vars,
	// loaded here and scoped by the data-theme the page root carries
	const styleCss = hostingStyle?.styleCss;
	useEffect(() => {
		if (!styleCss) return undefined;
		const el = document.createElement('style');
		el.setAttribute('data-flow-hosting-style', '');
		el.textContent = styleCss;
		document.head.appendChild(el);
		return () => el.remove();
	}, [styleCss]);

	// A setting the style sets takes precedence over its URL param, in every flavor
	const locked = hostingStyle?.locked;
	const styleableParam = useCallback(
		(key: string, setting: keyof NonNullable<typeof locked>) =>
			// Until the style loads it is not known which settings it locks
			!styleLoaded || locked?.[setting] ? null : urlParams.get(key),
		[styleLoaded, locked, urlParams]
	);

	const title = hostingStyle?.title || styleableParam('title', 'title');

	// Update the document title when provided via the style or the title query param
	useEffect(() => {
		if (title) {
			document.title = title;
		}
	}, [title]);

	const flowId =
		urlParams.get('flow') || env.DESCOPE_FLOW_ID || 'sign-up-or-in';

	// The flow fires ready again after a restart and keeps the params it restored,
	// so only the first ready decides.
	const readyHandled = useRef(false);
	const onReady = useCallback(() => {
		if (ssoAppId || readyHandled.current) return;
		readyHandled.current = true;
		setStoredSsoAppId(
			ssoAppRegex.exec(readRestoredSsoAppId(projectId, flowId))?.[0] || ''
		);
	}, [ssoAppId, projectId, flowId]);

	const debug =
		urlParams.get('debug') === 'true' || env.DESCOPE_FLOW_DEBUG === 'true';

	const done = urlParams.get('done') || false;

	const locale = urlParams.get('locale') || env.DESCOPE_LOCALE;

	const tenantId = urlParams.get('tenant') || env.DESCOPE_TENANT_ID;

	const background = prefixBareHexColor(
		hostingStyle?.background?.image ||
			hostingStyle?.background?.color ||
			styleableParam('bg', 'background') ||
			env.DESCOPE_BG ||
			env.DESCOPE_BG_COLOR
	);

	const storeLastAuthUser =
		urlParams.get('store_last_auth_user') === 'false' ||
		env.DESCOPE_STORE_LAST_AUTH_USER === 'false'
			? false
			: undefined;

	const persistTokens =
		urlParams.get('persist_tokens') === 'false' ||
		env.DESCOPE_PERSIST_TOKENS === 'false'
			? false
			: undefined;

	// opt-in: send the current session JWT on flow start/next requests, exposing
	// its validated claims to the flow via the sessionJwtClaims context key
	const sendSessionToken =
		urlParams.get('send_session_token') === 'true' ||
		env.DESCOPE_SEND_SESSION_TOKEN === 'true'
			? true
			: undefined;

	// opt-in: the passkey domain (WebAuthn RP ID) for this page, accepted by the server only if the project allows it
	const passkeyDomain = urlParams.get('passkey_domain') || undefined;

	const theme = (urlParams.get('theme') ||
		env.DESCOPE_FLOW_THEME) as React.ComponentProps<typeof Descope>['theme'];

	// userCode stays unconditional, exactly as before, so the device-code flow is
	// untouched; any `form.<key>` params are merged on top.
	const form = {
		userCode: urlParams.get('user_code') || '',
		...getFormParams(urlParams)
	};

	const bodyCss = useMemo(() => {
		const css: CSSProperties = {};
		try {
			if (!background?.startsWith('https://')) {
				if (background?.startsWith('http://')) {
					// eslint-disable-next-line no-console
					console.error(`background must be a https:// URL`);
				}
				throw new Error();
			}
			const url = new URL(background ?? '');
			// We want url("https://whatever.invalid") with any quotes escaped correctly
			// so JSON.stringify is a convenient option.
			css.backgroundImage = `url(${JSON.stringify(url.toString())})`;
			logger.log('Using background url', url);
		} catch (err) {
			logger.log('Using background as color', background);
			css.backgroundColor = background;
		}

		return css;
	}, [background]);

	const { containerCss, containerClasses } = useMemo(() => {
		const isSsoSetupFlow = flowId === 'saml-config' || flowId === 'sso-config';
		const isWideContainer = urlParams.get('wide') === 'true' || isSsoSetupFlow;

		const stylePreset = hostingStyle?.container?.shadow;
		const shadowParam = styleableParam('shadow', 'shadow');
		const shadow =
			stylePreset !== undefined
				? stylePreset !== 'none'
				: shadowParam !== 'false';

		// A style size would turn off the wide layout, which the SSO setup pages need.
		// A URL wide=true keeps the style size, which takes precedence over the URL.
		const styleContainer = isSsoSetupFlow ? undefined : hostingStyle?.container;
		const width = getSizingValue({
			urlValue: styleableParam('width', 'width'),
			key: 'width',
			styleValue: styleContainer?.width,
			envVar: 'REACT_APP_FLOW_WIDTH'
		});
		const height = getSizingValue({
			urlValue: styleableParam('height', 'height'),
			key: 'height',
			styleValue: styleContainer?.height,
			envVar: 'REACT_APP_FLOW_HEIGHT'
		});
		const hasWidthHeight = width !== undefined || height !== undefined;

		const classes = clsx({
			'descope-base-container': shadow,
			'descope-wide-container': !hasWidthHeight && isWideContainer,
			'descope-login-container': !hasWidthHeight && !isWideContainer
		});

		// See: https://web.dev/blog/viewport-units
		// This is sensitive to mobile
		const css: CSSProperties = {
			width: width !== undefined ? `min(${width}, 100dvw)` : undefined,
			minHeight: height !== undefined ? `min(${height}, 100dvh)` : undefined,
			boxShadow: shadowCss(stylePreset)
		};

		return { containerCss: css, containerClasses: classes };
	}, [urlParams, flowId, hostingStyle, styleableParam]);

	const client = useMemo(() => getClientParams(urlParams), [urlParams]);

	const flowProps = {
		flowId,
		debug,
		sendSessionToken,
		passkeyDomain,
		locale,
		tenant: tenantId,
		theme,
		styleId,
		form,
		client,
		onReady,
		onError: (e: CustomEvent<{ errorCode?: string }>) => {
			// No usable session here. Hand back to the app rather than signing
			// the user in ourselves - see reportWidgetFlowUnauthenticated.
			if (isNoSessionError(e?.detail)) {
				reportWidgetFlowUnauthenticated();
			}
		},
		onSuccess: (e: CustomEvent<FlowJWTResponse>) => {
			// FIRST, and it returns. If this ran after the redirect branch below,
			// a flow carrying onSuccessRedirectUrl would navigate the popup away
			// instead of closing it, and the app would wait for the widget's
			// close-poll instead of being told.
			if (reportWidgetFlowFinished()) {
				return;
			}
			if (flowId === 'saml-config' || flowId === 'sso-config') {
				let search = window?.location.search;
				if (search) {
					search = `${search}&done=true`;
				} else {
					search = `?done=true`;
				}
				// build the new URL
				const newUrl = new URL(window?.location.origin);
				newUrl.pathname = window?.location.pathname;
				newUrl.search = search;
				window?.location.assign(newUrl.toString());
				return;
			}
			if (e?.detail?.flowOutput?.onSuccessRedirectUrl) {
				// block script/data-like schemes; custom app schemes are allowed
				const redirectUrl = getSafeRedirectUrl(
					e?.detail?.flowOutput?.onSuccessRedirectUrl
				);
				if (redirectUrl) {
					window?.location.assign(redirectUrl);
				} else {
					// eslint-disable-next-line no-console
					console.warn('Ignoring onSuccessRedirectUrl with unsupported scheme');
				}
			}
		},
		...((flowId === 'saml-config' || flowId === 'sso-config') && {
			autoFocus: false
		})
	};

	// Rendering before the style arrives would flash the default look
	if (!styleLoaded) return null;

	return (
		<AuthProvider
			projectId={projectId}
			baseUrl={baseUrl}
			hooks={{ beforeRequest: addAuthHostingHeader }}
			storeLastAuthenticatedUser={storeLastAuthUser}
			persistTokens={persistTokens}
		>
			<div
				className="app"
				style={bodyCss}
				data-testid="app"
				data-theme={styleCss ? flavor : undefined}
			>
				{!done && projectId && flowId && (
					<div
						className={containerClasses}
						style={containerCss}
						data-testid="descope-component"
					>
						<FlowGate baseUrl={baseUrl} projectId={projectId}>
							<Descope {...flowProps} />
						</FlowGate>
					</div>
				)}
				{!done && (!projectId || !flowId) && <Welcome />}
				{done && <Done />}
			</div>
		</AuthProvider>
	);
};

export default App;
