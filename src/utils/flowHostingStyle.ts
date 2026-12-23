import { env } from '../env';
import { getOriginWithBasePath } from '../shared/basePath';
import { logger } from './logger';
import type { ThemeFlavor } from './favicon';
import { fromCssString, isPaletteColorRef, readCssVars } from './stringUtils';

type ShadowPreset = 'none' | 'sm' | 'md' | 'lg' | 'xl' | '2xl';

/** The hosted page settings a style carries for one flavor, as published in its CSS vars. */
type FlowHostingStyle = {
	title?: string;
	background?: { color?: string; image?: string };
	container?: {
		width?: string;
		height?: string;
		shadow?: ShadowPreset;
	};
	/** The flavor's CSS vars from the published style, present when a setting references them */
	styleCss?: string;
	/** Settings the style sets in some flavor: their URL params do not apply */
	locked?: Record<FlowHostingSetting, boolean>;
};

type FlowHostingSetting =
	| 'title'
	| 'background'
	| 'width'
	| 'height'
	| 'shadow';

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
		? getOriginWithBasePath() + env.REACT_APP_CONTENT_BASE_URL
		: env.REACT_APP_CONTENT_BASE_URL;

// The published style is the same file the flow component loads. Each flavor holds its globals as
// CSS vars scoped to [data-theme="<flavor>"], with the default globals merged in, and its
// component CSS, where the logo component carries the favicons.
const STYLE_TIMEOUT_MS = 3000;

const fetchStyle = async (
	base: string,
	projectId: string,
	styleId: string | undefined
): Promise<unknown> => {
	// The page waits for the style before it renders, so a stalled download must not hold it
	const res = await fetch(
		`${base}/${projectId}/v2-beta/${encodeURIComponent(styleId || 'theme')}.json`,
		{ signal: AbortSignal.timeout?.(STYLE_TIMEOUT_MS) }
	);
	return res?.ok ? res.json() : undefined;
};

// The console stores the style's globals.flowHosting settings, which the style compiler turns
// into --descope-flow-hosting-* vars. Free text (title, image URL) is a quoted CSS string.
const FLOW_HOSTING_VAR_PREFIX = '--descope-flow-hosting-';

const SHADOW_PRESETS: ShadowPreset[] = ['none', 'sm', 'md', 'lg', 'xl', '2xl'];

const parseFlowHostingStyle = (css: string): FlowHostingStyle | undefined => {
	const vars = readCssVars(css, FLOW_HOSTING_VAR_PREFIX);
	if (!Object.keys(vars).length) return undefined;
	const shadow = vars['container-shadow'] as ShadowPreset;
	return {
		title: fromCssString(vars.title) || undefined,
		background: {
			color: vars['background-color'] || undefined,
			image: fromCssString(vars['background-image']) || undefined
		},
		container: {
			width: vars['container-width'] || undefined,
			height: vars['container-height'] || undefined,
			shadow: SHADOW_PRESETS.includes(shadow) ? shadow : undefined
		}
	};
};

const tryFetchStyle = async (
	base: string,
	projectId: string,
	styleId: string | undefined
): Promise<unknown> => {
	try {
		return await fetchStyle(base, projectId, styleId);
	} catch (e) {
		logger.error('Error fetching style:', e);
		return undefined;
	}
};

/**
 * Downloads the page's style and, when styleId names another style, the project's default style,
 * in that order. A styleId that cannot be loaded falls back to the default style.
 * Resolves empty when there is no content base or no style can be downloaded.
 */
const fetchStyleJsons = async ({
	projectId,
	styleId
}: {
	projectId: string;
	styleId?: string;
}): Promise<unknown[]> => {
	const base = getContentBaseUrl()?.replace(/\/+$/, '');
	if (!base || !projectId) return [];
	const named = !!styleId && styleId !== 'theme';
	const [style, defaultStyle] = await Promise.all([
		tryFetchStyle(base, projectId, styleId),
		named ? tryFetchStyle(base, projectId, undefined) : undefined
	]);
	return (style === undefined ? [defaultStyle] : [style, defaultStyle]).filter(
		(json) => json !== undefined
	);
};

/** The page's style alone, as fetchStyleJsons resolves it. */
const fetchStyleJson = async (args: {
	projectId: string;
	styleId?: string;
}): Promise<unknown> => (await fetchStyleJsons(args))[0];

const flavorCss = (styleJson: unknown, flavor: ThemeFlavor) => {
	const globals = (styleJson as Record<string, { globals?: unknown }>)?.[flavor]
		?.globals;
	return typeof globals === 'string' ? globals : undefined;
};

const SETTINGS: FlowHostingSetting[] = [
	'title',
	'background',
	'width',
	'height',
	'shadow'
];

const settingValue = (
	style: FlowHostingStyle | undefined,
	setting: FlowHostingSetting
) => {
	switch (setting) {
		case 'title':
			return style?.title;
		case 'background':
			return style?.background?.image || style?.background?.color
				? style.background
				: undefined;
		default:
			return style?.container?.[setting];
	}
};

/**
 * The hosted page settings of the page's style for one flavor. styleJsons holds the page's style
 * and then, when the page names another style, the project's default style. Only the page's style
 * and flavor supply values, so no page shows a setting from another flavor or style. A setting that
 * any flavor of these styles sets is locked: its URL param does not apply.
 * Undefined when no style has any setting, so the page falls back to its URL params and env.
 */
const readFlowHostingStyle = (
	styleJsons: unknown[],
	flavor: ThemeFlavor
): FlowHostingStyle | undefined => {
	const otherFlavor: ThemeFlavor = flavor === 'dark' ? 'light' : 'dark';
	const parsed = styleJsons.flatMap((json) =>
		[flavor, otherFlavor].map((f) => {
			const css = flavorCss(json, f);
			return css ? parseFlowHostingStyle(css) : undefined;
		})
	);
	if (parsed.every((style) => !style)) return undefined;

	const styleCss = flavorCss(styleJsons[0], flavor);
	const own = parsed[0];
	const style: FlowHostingStyle = {
		...own,
		locked: Object.fromEntries(
			SETTINGS.map((setting) => [
				setting,
				parsed.some((s) => settingValue(s, setting) !== undefined)
			])
		) as Record<FlowHostingSetting, boolean>
	};
	// Palette colors and shadow presets are var() references into the style's own CSS vars
	const usesStyleVars =
		isPaletteColorRef(style.background?.color) ||
		!!shadowCss(style.container?.shadow);
	return usesStyleVars && styleCss ? { ...style, styleCss } : style;
};

export {
	getContentBaseUrl,
	fetchStyleJson,
	fetchStyleJsons,
	readFlowHostingStyle,
	shadowCss
};
export type { FlowHostingStyle };
