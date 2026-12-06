import { env } from '../env';
import { logger } from './logger';
import type { ThemeFlavor } from './favicon';

type ShadowPreset = 'none' | 'sm' | 'md' | 'lg' | 'xl' | '2xl';

/** The hosted page settings a style carries for one flavor, as published in its CSS vars. */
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

// The console stores the style's globals.flowHosting settings, which the style compiler turns
// into --descope-flow-hosting-* vars. Free text (title, image URL) is a quoted CSS string.
const FLOW_HOSTING_VAR =
	/--descope-flow-hosting-([a-z-]+):\s*("(?:[^"\\]|\\[\s\S])*"|[^;}]*)/g;

const MAX_CODE_POINT = 0x10ffff;

const fromCssString = (value?: string) => {
	const quoted = value?.match(/^"((?:[^"\\]|\\[\s\S])*)"$/);
	if (!quoted) return value;
	return quoted[1].replace(
		/\\([0-9a-fA-F]{1,6})\s?|\\([\s\S])/g,
		(_match, hex: string | undefined, ch: string | undefined) => {
			if (hex === undefined) return ch ?? '';
			const codePoint = parseInt(hex, 16);
			return codePoint > 0 && codePoint <= MAX_CODE_POINT
				? String.fromCodePoint(codePoint)
				: '\ufffd';
		}
	);
};

const SHADOW_PRESETS: ShadowPreset[] = ['none', 'sm', 'md', 'lg', 'xl', '2xl'];

const parseFlowHostingStyle = (css: string): FlowHostingStyle | undefined => {
	const vars: Record<string, string> = {};
	css.replace(FLOW_HOSTING_VAR, (_match, name: string, value: string) => {
		vars[name] = value.trim();
		return '';
	});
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
			shadow: SHADOW_PRESETS.includes(shadow) ? shadow : undefined,
			wide: vars['container-wide'] === 'true' || undefined
		}
	};
};

/**
 * Reads the hosted page settings of a style flavor from the project's published style.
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
	try {
		const styleCss = await fetchStyleCss(
			base.replace(/\/+$/, ''),
			projectId,
			styleId,
			flavor
		);
		const style = styleCss && parseFlowHostingStyle(styleCss);
		if (!style) return undefined;
		// Palette colors and shadow presets are var() references into the style's own CSS vars
		const usesStyleVars =
			PALETTE_REF.test(style.background?.color ?? '') ||
			!!shadowCss(style.container?.shadow);
		return usesStyleVars ? { ...style, styleCss } : style;
	} catch (e) {
		logger.error('Error fetching flow hosting style:', e);
		return undefined;
	}
};

export { getContentBaseUrl, fetchFlowHostingStyle, shadowCss };
export type { FlowHostingStyle };
