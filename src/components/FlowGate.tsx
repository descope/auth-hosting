import React, { PropsWithChildren, useEffect, useState } from 'react';
import ErrorScreen from '../Error';
import { AUTH_HOSTING_HEADER } from '../shared/authHostingHeader';
import {
	claimedWidgetOpenerOrigin,
	confirmWidgetOpener,
	setWidgetOpenerApproved
} from '../utils/widgetPopup';

const RETRY_BASE_MS = 2000;
const RETRY_MAX_DELAY_MS = 20000;
// Total time spent waiting between retries. With no Retry-After header the
// waits are 2, 4, 8, 16, 20 and 20 seconds (70 s).
const RETRY_TOTAL_BUDGET_MS = 75000;
// A request that gets no answer in this time counts as a network error, so a
// stalled check never leaves the page blank.
const REQUEST_TIMEOUT_MS = 10000;

// Retry-After in seconds, or undefined when absent or not a plain number.
const retryAfterMs = (res: Response): number | undefined => {
	const seconds = Number(res.headers?.get('Retry-After'));
	return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : undefined;
};

type Verdict = 'pending' | 'allowed' | 'blocked';

type FlowGateProps = PropsWithChildren<{
	baseUrl: string | undefined;
	projectId: string;
}>;

// Waits for the orchestration service to answer whether the current domain is
// approved before rendering the flow. Only a clear "yes" (2xx with
// { success: true }) or a failure on our side (network error, 5xx) lets the
// flow render, so a transient outage never blanks the page. Any other answer
// shows the error screen. A 429 is retried with backoff for about a minute
// (honouring Retry-After) and then shows the error screen. When no request is
// sent (no base URL or project id) the flow renders at once.
//
// When this window is a widget popup there is a second question to answer, and
// it takes two separate checks that each cover the other's blind spot:
//
//   is the opener allowed?  -> openerApproved, the project's trusted domains
//   is it really there?     -> confirmWidgetOpener, the postMessage handshake
//
// Trusted domains alone lets a hostile page claim the customer's real app
// origin; the handshake alone lets it claim its own. Both must pass.
//
// The flow is held back until they do, because a flow that finished first would
// report to an opener we had not checked. Reporting fails closed - an opener we
// cannot vouch for is told nothing, and this page behaves like an ordinary
// hosted login.
const FlowGate: React.FC<FlowGateProps> = ({
	baseUrl,
	projectId,
	children
}) => {
	const [verdict, setVerdict] = useState<Verdict>(
		baseUrl && projectId ? 'pending' : 'allowed'
	);
	const [waitingForOpener, setWaitingForOpener] = useState(() =>
		Boolean(claimedWidgetOpenerOrigin())
	);

	useEffect(() => {
		let active = true;
		const openerOrigin = claimedWidgetOpenerOrigin();

		const settleOpener = (approved: boolean, reason?: string) => {
			if (!active) return;
			if (!approved && openerOrigin && reason) {
				// A configuration mistake looks exactly like an attack from here,
				// so say what to fix rather than going quiet. Same reason App.tsx
				// reports a bad ?width= straight to the console: logger is silent
				// outside development, and this has to be visible in production.
				// eslint-disable-next-line no-console
				console.error(`[Descope widget popup] ${reason}`);
			}
			setWidgetOpenerApproved(approved);
			setWaitingForOpener(false);
		};

		if (!baseUrl || !projectId) {
			settleOpener(false);
			return undefined;
		}

		const url = new URL(
			`${baseUrl.replace(/\/+$/, '')}/v1/flow/validate-domain`
		);
		if (openerOrigin) {
			url.searchParams.set('openerOrigin', openerOrigin);
		}

		// Started now, not after the request: it is two postMessage calls inside
		// the browser, so running it alongside costs nothing.
		const handshake = openerOrigin
			? confirmWidgetOpener()
			: Promise.resolve(false);

		let timer: ReturnType<typeof setTimeout> | undefined;
		let requestTimer: ReturnType<typeof setTimeout> | undefined;
		const controller = new AbortController();
		const sleep = (ms: number) =>
			new Promise<void>((resolve) => {
				timer = setTimeout(resolve, ms);
			});

		const check = async (): Promise<{ verdict: Verdict; body?: any }> => {
			let waited = 0;
			for (let attempt = 0; ; attempt += 1) {
				let res: Response;
				try {
					requestTimer = setTimeout(
						() => controller.abort(),
						REQUEST_TIMEOUT_MS
					);
					// eslint-disable-next-line no-await-in-loop
					res = await fetch(url.toString(), {
						method: 'POST',
						signal: controller.signal,
						headers: {
							Authorization: `Bearer ${projectId}`,
							'x-descope-project-id': projectId,
							// The same header the flow sends, so this asks the question the flow will be
							// asked: may the auth hosting app run this project's flow?
							[AUTH_HOSTING_HEADER]: '1'
						}
					});
				} catch {
					// Network error or timeout: render, the backend still enforces the check.
					return { verdict: 'allowed' };
				} finally {
					clearTimeout(requestTimer);
				}

				if (res.status === 429) {
					const delay = Math.min(
						retryAfterMs(res) ?? RETRY_BASE_MS * 2 ** attempt,
						RETRY_MAX_DELAY_MS
					);
					if (!active || waited + delay > RETRY_TOTAL_BUDGET_MS) {
						return { verdict: 'blocked' };
					}
					waited += delay;
					// eslint-disable-next-line no-await-in-loop
					await sleep(delay);
					if (!active) return { verdict: 'blocked' };
				} else if (res.ok) {
					try {
						// eslint-disable-next-line no-await-in-loop
						const body = await res.json();
						return {
							verdict: body?.success === true ? 'allowed' : 'blocked',
							body
						};
					} catch {
						// A 2xx that is not JSON did not come from the domain check.
						return { verdict: 'blocked' };
					}
				} else if (res.status >= 500) {
					return { verdict: 'allowed' };
				} else {
					return { verdict: 'blocked' };
				}
			}
		};

		// Set once the domain check has a verdict, so a later handshake failure cannot turn it
		// into 'allowed'.
		let decided = false;
		check()
			.then(async (result) => {
				decided = true;
				if (active) setVerdict(result.verdict);
				const trusted = result.body?.openerApproved === true;
				const real = await handshake;
				settleOpener(
					trusted && real,
					trusted
						? `The page that opened this one claims to be ${openerOrigin} but never answered the handshake, so the flow will not report back to it. An older widget version, or a page pretending to be that origin.`
						: `The page that opened this one, ${openerOrigin}, is not covered by this project's Trusted Domains, so the flow will not report back to it. Add that domain under Trusted Domains in the Descope console.`
				);
			})
			.catch(() => {
				// Reporting fails closed: saying nothing is always safe.
				if (active && !decided) setVerdict('allowed');
				settleOpener(
					false,
					`Could not check the page that opened this one (${openerOrigin}), so the flow will not report back to it.`
				);
			});
		return () => {
			active = false;
			clearTimeout(timer);
			clearTimeout(requestTimer);
			controller.abort();
		};
	}, [baseUrl, projectId]);

	if (verdict === 'blocked') {
		return <ErrorScreen />;
	}

	if (verdict === 'pending' || waitingForOpener) {
		return null;
	}

	return children as React.ReactElement;
};

export default FlowGate;
