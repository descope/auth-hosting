import { env } from '../env';
import { logger } from './logger';
import type { ThemeFlavor } from './favicon';

type ShadowPreset = 'none' | 'sm' | 'md' | 'lg' | 'xl' | '2xl';

/** The hosted page settings a style carries for one flavor, as published in config.json. */
type FlowHostingStyle = {
	title?: string;
	background?: { color?: string; image?: string };
	container?: {
		width?: string;
		height?: string;
		shadow?: ShadowPreset;
		wide?: boolean;
	};
	/** The flavor's CSS vars from the published style, present when a setting references them */
	styleCss?: string;
};

const PALETTE_REF = /^var\(--descope-colors-[a-z0-9-]+\)$/;

// The flow container's shadow presets (web-components-ui theme/components/container.js), built on
// the style's shadow size vars. The colors are container component vars, absent from the style globals.
const shadowCss = (preset?: ShadowPreset) => {
	if (!preset || preset === 'none') return undefined;
	if (preset === '2xl') return 'var(--descope-shadow-wide-2xl) #00000050';
	return `var(--descope-shadow-wide-${preset}) #00000020, var(--descope-shadow-narrow-${preset}) #00000020`;
};

/** Where the flow component loads the project's static files from (index.tsx hands it the same base). */
const getContentBaseUrl = () =>
	env.REACT_APP_CONTENT_BASE_URL?.startsWith('/')
		? window.location.origin + env.REACT_APP_CONTENT_BASE_URL
		: env.REACT_APP_CONTENT_BASE_URL;

// config.json keys the default style "default"; the flow component calls it "theme"
const toStyleKey = (styleId?: string) =>
	!styleId || styleId === 'theme' ? 'default' : styleId;

// The published style (the same file the flow component loads) holds each flavor's globals as
// CSS vars scoped to [data-theme="<flavor>"], with the default globals merged in.
const fetchStyleCss = async (
	base: string,
	projectId: string,
	styleId: string | undefined,
	flavor: ThemeFlavor
) => {
	const res = await fetch(
		`${base}/${projectId}/v2-beta/${encodeURIComponent(styleId || 'theme')}.json`
	);
	if (!res?.ok) return undefined;
	const css = (await res.json())?.[flavor]?.globals;
	return typeof css === 'string' ? css : undefined;
};

/**
 * Reads the hosted page settings of a style flavor from the project's published config.json.
 * Resolves undefined whenever there is nothing usable, so the page falls back to its URL params and env.
 */
const fetchFlowHostingStyle = async ({
	projectId,
	styleId,
	flavor
}: {
	projectId: string;
	styleId?: string;
	flavor: ThemeFlavor;
}): Promise<FlowHostingStyle | undefined> => {
	const base = getContentBaseUrl();
	if (!base || !projectId) return undefined;
	const root = base.replace(/\/+$/, '');
	try {
		const res = await fetch(`${root}/${projectId}/v2-beta/config.json`);
		if (!res?.ok) return undefined;
		const config = await res.json();
		const key = toStyleKey(styleId);
		// cssTemplate holds the default style when config.json is published without multi-style
		const style =
			config?.styles?.[key] ??
			(key === 'default' ? config?.cssTemplate : undefined);
		const flowHosting = style?.[flavor]?.flowHosting;
		if (!flowHosting || typeof flowHosting !== 'object') return undefined;
		const paletteColor = PALETTE_REF.test(flowHosting.background?.color ?? '');
		const presetShadow = !!shadowCss(flowHosting.container?.shadow);
		if (!paletteColor && !presetShadow) return flowHosting;
		const styleCss = await fetchStyleCss(root, projectId, styleId, flavor);
		if (styleCss) return { ...flowHosting, styleCss };
		// without the vars these settings would render a transparent page and no shadow
		return {
			...flowHosting,
			background: paletteColor
				? { ...flowHosting.background, color: undefined }
				: flowHosting.background,
			container: presetShadow
				? { ...flowHosting.container, shadow: undefined }
				: flowHosting.container
		};
	} catch (e) {
		logger.error('Error fetching flow hosting style:', e);
		return undefined;
	}
};

export { getContentBaseUrl, fetchFlowHostingStyle, shadowCss };
export type { FlowHostingStyle };
