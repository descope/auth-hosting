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
};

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
 * Downloads the project's published style, or the default style when styleId is empty.
 * A styleId that cannot be loaded falls back to the default style.
 * Resolves undefined when there is no content base or no style can be downloaded.
 */
const fetchStyleJson = async ({
	projectId,
	styleId
}: {
	projectId: string;
	styleId?: string;
}): Promise<unknown> => {
	const base = getContentBaseUrl()?.replace(/\/+$/, '');
	if (!base || !projectId) return undefined;
	const style = await tryFetchStyle(base, projectId, styleId);
	if (style !== undefined || !styleId || styleId === 'theme') return style;
	return tryFetchStyle(base, projectId, undefined);
};

const flavorCss = (styleJson: unknown, flavor: ThemeFlavor) => {
	const globals = (styleJson as Record<string, { globals?: unknown }>)?.[flavor]
		?.globals;
	return typeof globals === 'string' ? globals : undefined;
};

const hasBackground = (style?: FlowHostingStyle) =>
	!!(style?.background?.color || style?.background?.image);

/**
 * The hosted page settings of one style flavor. A setting the flavor leaves unset is taken from
 * the other flavor, so both flavors show the same settings unless one overrides them.
 * Undefined when the style has none, so the page falls back to its URL params and env.
 */
const readFlowHostingStyle = (
	styleJson: unknown,
	flavor: ThemeFlavor
): FlowHostingStyle | undefined => {
	const otherFlavor = flavor === 'dark' ? 'light' : 'dark';
	const ownCss = flavorCss(styleJson, flavor);
	const otherCss = flavorCss(styleJson, otherFlavor);
	const own = ownCss ? parseFlowHostingStyle(ownCss) : undefined;
	const other = otherCss ? parseFlowHostingStyle(otherCss) : undefined;
	if (!own && !other) return undefined;
	const style: FlowHostingStyle = {
		title: own?.title ?? other?.title,
		// color and image are one setting: an image from the other flavor must not cover this one's color
		background: hasBackground(own) ? own?.background : other?.background,
		container: {
			width: own?.container?.width ?? other?.container?.width,
			height: own?.container?.height ?? other?.container?.height,
			shadow: own?.container?.shadow ?? other?.container?.shadow
		}
	};
	// The page root carries this flavor's data-theme, so the other flavor's vars are re-scoped to it
	const styleCss =
		ownCss ??
		otherCss?.replace(
			/\[data-theme=(["']?)(?:light|dark)\1\]/g,
			`[data-theme=$1${flavor}$1]`
		);
	// Palette colors and shadow presets are var() references into the style's own CSS vars
	const usesStyleVars =
		isPaletteColorRef(style.background?.color) ||
		!!shadowCss(style.container?.shadow);
	return usesStyleVars ? { ...style, styleCss } : style;
};

export { getContentBaseUrl, fetchStyleJson, readFlowHostingStyle, shadowCss };
export type { FlowHostingStyle };
