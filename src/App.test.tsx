import '@testing-library/jest-dom';
import React, { PropsWithChildren } from 'react';
import {
	render,
	fireEvent,
	screen,
	waitFor,
	renderHook,
	within
} from '@testing-library/react';
import App from './App';
import packageJson from '../package.json';
import useOidcMfa from './hooks/useOidcMfa';
import { env } from './env';
import { fetchStyleJson, readFlowHostingStyle } from './utils/flowHostingStyle';

const mockDescope = jest.fn();
const mockAuthProvider = jest.fn();

// What the flow hands back on success. A flow can carry an
// onSuccessRedirectUrl, so a test needs to be able to put one there.
let mockFlowOutput: Record<string, unknown> = {};

jest.mock('@descope/react-sdk', () => {
	// taken now: beforeEach resets the module registry, and a React copy
	// required later is not the one that renders this component
	const { useEffect } = jest.requireActual('react');
	return {
		...jest.requireActual('@descope/react-sdk'),
		Descope: ({
			onSuccess,
			...props
		}: {
			onSuccess: (e?: unknown) => void;
			onReady: () => void;
		}) => {
			mockDescope(props);
			// the flow web component fires ready once it renders
			const { onReady } = props;
			useEffect(() => onReady(), [onReady]);
			return (
				<>
					<button
						data-testid="descope-button"
						type="button"
						onClick={onSuccess}
					>
						Descope
					</button>
					<button
						data-testid="descope-button-with-output"
						type="button"
						onClick={() =>
							onSuccess({ detail: { flowOutput: mockFlowOutput } })
						}
					>
						Descope with output
					</button>
				</>
			);
		},
		AuthProvider: (props: PropsWithChildren<{ [key: string]: string }>) => {
			const { children } = props;
			mockAuthProvider(props);
			return <div>{children}</div>;
		}
	};
});

const validProjectId = 'P2Sn0gttY5sY4Zu6WDGAAEJ4VTrv';
const invalidProjectId = 'P2Qbs5l8F1kD1g2inbBktiCDumm';
const baseUrl = 'https://api.descope.test';
const flowId = 'test';
const debug = true;

const mockFetch = jest.fn();
// Default answer for every fetch: the domain check passes.
const domainApproved = {
	ok: true,
	status: 200,
	json: async () => ({ success: true })
};
global.fetch = mockFetch;

describe('App component', () => {
	beforeAll(() => {
		Object.defineProperty(window, 'location', {
			value: {
				href: 'http://localhost:3000/',
				pathname: '',
				origin: 'http://localhost:3000',
				replace: jest.fn((href: string) => {
					window.location.href = href;
				})
			},
			writable: true
		});
		Object.defineProperty(navigator, 'clipboard', {
			value: {
				writeText: jest.fn()
			}
		});
	});

	beforeEach(() => {
		jest.resetModules();
		mockFetch.mockReset();
		mockFetch.mockResolvedValue(domainApproved);
		delete env.REACT_APP_DESCOPE_BASE_URL;
		delete env.REACT_APP_USE_ORIGIN_BASE_URL;
		env.DESCOPE_PROJECT_ID = '';
		window.location.pathname = '';
		window.localStorage.clear();
	});

	test('displays Welcome component when projectId is missing', async () => {
		window.location.pathname = `/${packageJson.homepage}/${invalidProjectId}`;

		render(<App />);
		expect(await screen.findByTestId('welcome-component')).toBeInTheDocument();
		expect(
			await screen.findByTestId('welcome-copy-component')
		).toBeInTheDocument();
		expect(await screen.findByTestId('welcome-copy-icon')).toBeInTheDocument();
		fireEvent.click(screen.getByTestId('welcome-copy-component'));
		await screen.findByTestId('welcome-copied-icon');
		expect(screen.getByTestId('welcome-component')).toHaveTextContent(
			`/${packageJson.homepage}/`
		);
	});

	// The backend refuses a disabled project's flow on this header alone, so the app has to send it
	// on everything its flow does. AuthProvider takes no baseHeaders; the hook is the way in.
	test('tells the backend the flow is running in the auth hosting app', async () => {
		window.location.pathname = `/${packageJson.homepage}/${validProjectId}`;
		render(<App />);
		expect(await screen.findByTestId('descope-component')).toBeInTheDocument();
		const props = mockAuthProvider.mock.calls.at(-1)?.[0];
		// The hook is what reaches the flow's own requests; assert what it does to one.
		expect(
			props.hooks.beforeRequest({ path: '/v1/flow/start', method: 'POST' })
		).toEqual(
			expect.objectContaining({
				headers: expect.objectContaining({ 'x-descope-auth-hosting': '1' })
			})
		);
	});

	test('displays Descope component when projectId is valid and part of the location', async () => {
		window.location.pathname = `/${packageJson.homepage}/${validProjectId}`;
		render(<App />);
		expect(await screen.findByTestId('descope-component')).toBeInTheDocument();
		expect(mockAuthProvider).toHaveBeenCalledWith(
			// baseUrl is undefined by default
			expect.objectContaining({ baseUrl: undefined })
		);
	});

	test('displays welcome component when projectId is invalid and part of the location', async () => {
		window.location.pathname = `/${packageJson.homepage}/${invalidProjectId}`;
		render(<App />);
		expect(await screen.findByTestId('welcome-component')).toBeInTheDocument();
	});

	test('displays Descope component when projectId is valid and as an env var', async () => {
		env.DESCOPE_PROJECT_ID = validProjectId;
		render(<App />);
		expect(await screen.findByTestId('descope-component')).toBeInTheDocument();
	});

	test('displays welcome component when projectId is invalid and as an env var', async () => {
		env.DESCOPE_PROJECT_ID = invalidProjectId;
		render(<App />);
		expect(await screen.findByTestId('welcome-component')).toBeInTheDocument();
	});

	test('displays Descope component when projectId is valid and part of the location and env', async () => {
		env.DESCOPE_PROJECT_ID = validProjectId;
		window.location.pathname = `/${packageJson.homepage}/${validProjectId}`;
		render(<App />);
		expect(await screen.findByTestId('descope-component')).toBeInTheDocument();
	});

	test('that the baseUrl is the same as the origin', async () => {
		env.REACT_APP_USE_ORIGIN_BASE_URL = 'true';
		Object.defineProperty(window.location, 'origin', {
			value: baseUrl
		});
		window.location.pathname = `/${packageJson.homepage}/${validProjectId}`;
		render(<App />);
		await waitFor(() =>
			expect(mockAuthProvider).toHaveBeenCalledWith(
				expect.objectContaining({ baseUrl })
			)
		);
	});

	test('that the flow can be customized with env', async () => {
		env.REACT_APP_DESCOPE_BASE_URL = baseUrl;
		env.DESCOPE_FLOW_ID = flowId;
		env.DESCOPE_FLOW_DEBUG = debug.toString();

		window.location.pathname = `/${packageJson.homepage}/${validProjectId}`;
		render(<App />);
		await waitFor(() =>
			expect(mockAuthProvider).toHaveBeenCalledWith(
				expect.objectContaining({ baseUrl })
			)
		);
		await waitFor(() =>
			expect(mockDescope).toHaveBeenCalledWith(
				expect.objectContaining({ debug, flowId })
			)
		);
	});

	test('that the flow can be customized with search params', async () => {
		window.location.pathname = `/${packageJson.homepage}/${validProjectId}`;
		window.location.search = `?debug=${debug}&flow=${flowId}&user_code=12345&client.k1=v1&client.k2=v2&client.k3=82`;
		render(<App />);
		await waitFor(() =>
			expect(mockDescope).toHaveBeenCalledWith(
				expect.objectContaining({
					debug,
					flowId,
					form: { userCode: '12345' },
					client: { k1: 'v1', k2: 'v2', k3: '82' }
				})
			)
		);
	});

	test('that send_session_token search param enables sendSessionToken', async () => {
		window.location.pathname = `/${packageJson.homepage}/${validProjectId}`;
		window.location.search = `?flow=${flowId}&send_session_token=true`;
		render(<App />);
		await waitFor(() =>
			expect(mockDescope).toHaveBeenCalledWith(
				expect.objectContaining({ flowId, sendSessionToken: true })
			)
		);
	});

	test('that passkey_domain search param sets passkeyDomain', async () => {
		window.location.pathname = `/${packageJson.homepage}/${validProjectId}`;
		window.location.search = `?flow=${flowId}&passkey_domain=app.example.com`;
		render(<App />);
		await waitFor(() =>
			expect(mockDescope).toHaveBeenCalledWith(
				expect.objectContaining({ flowId, passkeyDomain: 'app.example.com' })
			)
		);
	});

	test('that passkeyDomain is not set by default', async () => {
		window.location.pathname = `/${packageJson.homepage}/${validProjectId}`;
		window.location.search = `?flow=${flowId}`;
		render(<App />);
		await waitFor(() =>
			expect(mockDescope).toHaveBeenCalledWith(
				expect.objectContaining({ flowId, passkeyDomain: undefined })
			)
		);
	});

	test('that sendSessionToken is off by default', async () => {
		window.location.pathname = `/${packageJson.homepage}/${validProjectId}`;
		window.location.search = `?flow=${flowId}`;
		render(<App />);
		await waitFor(() =>
			expect(mockDescope).toHaveBeenCalledWith(
				expect.objectContaining({ flowId, sendSessionToken: undefined })
			)
		);
	});

	test('sets the document title from the title search param', async () => {
		window.location.pathname = `/${packageJson.homepage}/${validProjectId}`;
		window.location.search = `?title=My%20Custom%20Title`;
		render(<App />);
		await waitFor(() => expect(document.title).toBe('My Custom Title'));
	});

	describe('onSuccess callback', () => {
		beforeEach(() => {
			jest.clearAllMocks();
			env.DESCOPE_PROJECT_ID = 'P123456789012345678901234567';
			env.DESCOPE_FLOW_ID = 'saml-config';
			env.REACT_APP_DESCOPE_BASE_URL = baseUrl;

			// Set the ssoAppId URL parameter
			Object.defineProperty(window, 'location', {
				value: {
					...window.location,
					search: '?sso_app_id=testSsoAppId',
					pathname: '/test',
					assign: jest.fn()
				},
				writable: true
			});
		});

		it('should update the URL with done=true when onSuccess is triggered', async () => {
			render(<App />);

			const descopeButton = await screen.findByTestId('descope-button');
			fireEvent.click(descopeButton);

			await waitFor(() => {
				expect(window.location.assign).toHaveBeenCalledWith(
					`${baseUrl}/test?sso_app_id=testSsoAppId&done=true`
				);
			});
		});

		it('should update the URL with done=true when onSuccess is triggered without existing search params', async () => {
			Object.defineProperty(window, 'location', {
				value: {
					...window.location,
					search: '',
					pathname: '/test',
					assign: jest.fn()
				},
				writable: true
			});

			render(<App />);

			const descopeButton = await screen.findByTestId('descope-button');
			fireEvent.click(descopeButton);

			await waitFor(() => {
				expect(window.location.assign).toHaveBeenCalledWith(
					`${baseUrl}/test?done=true`
				);
			});
		});

		// Guards the branch that sits directly below the widget-popup early
		// return added for popup mode. Nothing covered it before, so a wrong
		// return there would have stopped every success redirect silently.
		it('follows a flow onSuccessRedirectUrl on a normal hosted login', async () => {
			env.DESCOPE_FLOW_ID = 'sign-up-or-in';
			mockFlowOutput = {
				onSuccessRedirectUrl: 'https://app.example.com/after'
			};

			render(<App />);
			fireEvent.click(await screen.findByTestId('descope-button-with-output'));

			await waitFor(() => {
				expect(window.location.assign).toHaveBeenCalledWith(
					'https://app.example.com/after'
				);
			});
		});

		it('does not follow a javascript: onSuccessRedirectUrl', async () => {
			env.DESCOPE_FLOW_ID = 'sign-up-or-in';
			// eslint-disable-next-line no-script-url
			mockFlowOutput = { onSuccessRedirectUrl: 'javascript:void(0)' };
			const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

			render(<App />);
			fireEvent.click(await screen.findByTestId('descope-button-with-output'));

			await waitFor(() => {
				expect(warnSpy).toHaveBeenCalledWith(
					'Ignoring onSuccessRedirectUrl with unsupported scheme'
				);
			});
			expect(window.location.assign).not.toHaveBeenCalled();
			warnSpy.mockRestore();
		});

		it('follows a custom app scheme onSuccessRedirectUrl', async () => {
			env.DESCOPE_FLOW_ID = 'sign-up-or-in';
			mockFlowOutput = { onSuccessRedirectUrl: 'myapp://callback' };

			render(<App />);
			fireEvent.click(await screen.findByTestId('descope-button-with-output'));

			await waitFor(() => {
				expect(window.location.assign).toHaveBeenCalledWith('myapp://callback');
			});
		});

		it('navigates nowhere when the flow carries no redirect', async () => {
			env.DESCOPE_FLOW_ID = 'sign-up-or-in';
			mockFlowOutput = {};

			render(<App />);
			fireEvent.click(await screen.findByTestId('descope-button-with-output'));

			await waitFor(() => {
				expect(window.location.assign).not.toHaveBeenCalled();
			});
		});
	});

	describe('container sizing options', () => {
		beforeEach(() => {
			jest.clearAllMocks();
			env.REACT_APP_BASE_FUNCTIONS_URL = 'https://example.com';
			env.DESCOPE_PROJECT_ID = 'P1234567890123456789012345678901';
			window.location.pathname = `/${packageJson.homepage}/${validProjectId}`;
			window.location.search = '';
			delete env.REACT_APP_FLOW_WIDTH;
			delete env.REACT_APP_FLOW_HEIGHT;
			env.DESCOPE_FLOW_ID = 'test';

			Object.defineProperty(window, 'location', {
				value: {
					...window.location,
					search: '?sso_app_id=testSsoAppId',
					pathname: '/test'
				},
				writable: true
			});
		});

		it('normal', async () => {
			render(<App />);

			expect(await screen.findByTestId('descope-component')).toHaveClass(
				'descope-base-container',
				'descope-login-container'
			);
		});

		it('without shadow', async () => {
			window.location.search = '?shadow=false';
			render(<App />);

			expect(await screen.findByTestId('descope-component')).toHaveClass(
				'descope-login-container'
			);
		});

		it('wide', async () => {
			window.location.search = '?wide=true';
			render(<App />);

			expect(await screen.findByTestId('descope-component')).toHaveClass(
				'descope-base-container',
				'descope-wide-container'
			);
		});

		it('wide irrelevant if width/height set', async () => {
			env.REACT_APP_FLOW_WIDTH = '100px';
			render(<App />);

			expect(await screen.findByTestId('descope-component')).toHaveClass(
				'descope-base-container'
			);

			expect(await screen.findByTestId('descope-component')).toHaveStyle(
				'width: min(100px, 100dvw);'
			);
		});

		it('width and height set in pixels', async () => {
			env.REACT_APP_FLOW_WIDTH = '100px';
			env.REACT_APP_FLOW_HEIGHT = '300px';
			render(<App />);

			expect(await screen.findByTestId('descope-component')).toHaveClass(
				'descope-base-container'
			);

			expect(await screen.findByTestId('descope-component')).toHaveStyle({
				width: 'min(100px, 100dvw)',
				'min-height': 'min(300px, 100dvh)'
			});
		});

		it('width and height set in percentage', async () => {
			env.REACT_APP_FLOW_WIDTH = '50%';
			env.REACT_APP_FLOW_HEIGHT = '25%';
			render(<App />);

			expect(await screen.findByTestId('descope-component')).toHaveClass(
				'descope-base-container'
			);

			expect(await screen.findByTestId('descope-component')).toHaveStyle({
				width: 'min(50dvw, 100dvw)',
				'min-height': 'min(25dvh, 100dvh)'
			});
		});

		it('width invalid', async () => {
			env.REACT_APP_FLOW_WIDTH = '50 blabla';
			render(<App />);

			expect(await screen.findByTestId('descope-component')).toHaveClass(
				'descope-base-container',
				'descope-login-container'
			);
			expect(
				await screen.findByTestId('descope-component')
			).not.toHaveAttribute('style');
		});
	});

	describe('favicon', () => {
		beforeEach(() => {
			jest.clearAllMocks();
			env.REACT_APP_BASE_FUNCTIONS_URL = 'https://example.com';
			env.REACT_APP_FAVICON_URL = 'https://example.com/favicon.ico';
			env.DESCOPE_PROJECT_ID = 'P1234567890123456789012345678901';

			Object.defineProperty(window, 'location', {
				value: {
					...window.location,
					search: '?sso_app_id=testSsoAppId',
					pathname: '/test'
				},
				writable: true
			});
		});

		afterEach(() => {
			// clean head after each test
			document.head.innerHTML = '';
		});

		it('should update the favicon when all conditions are met', async () => {
			mockFetch.mockResolvedValueOnce({
				ok: true,
				status: 200
			});

			env.REACT_APP_DEFAULT_FAVICON_URL =
				'https://example.com/default-favicon.ico';
			env.REACT_APP_FAVICON_URL_TEMPLATE =
				'https://example.com/{projectId}/{ssoAppId}/new-favicon.ico';
			render(<App />);

			await waitFor(() => {
				// eslint-disable-next-line testing-library/no-node-access -- can't query head with screen
				const link = document.head.querySelector(
					"link[rel~='icon']"
				) as HTMLLinkElement;
				expect(link).toBeInTheDocument();
			});

			await waitFor(() => {
				// eslint-disable-next-line testing-library/no-node-access -- can't query head with screen
				const link = document.head.querySelector(
					"link[rel~='icon']"
				) as HTMLLinkElement;
				expect(link.href).toBe(
					'https://example.com/P1234567890123456789012345678901/testSsoAppId/new-favicon.ico'
				);
			});
		});

		it('should not update the favicon if the response is not ok', async () => {
			env.REACT_APP_DEFAULT_FAVICON_URL =
				'https://example.com/default-favicon.ico-default';
			env.REACT_APP_FAVICON_URL_TEMPLATE =
				'https://example.com/{projectId}/{ssoAppId}/new-favicon.ico';

			mockFetch.mockResolvedValueOnce({
				ok: false,
				status: 404
			});

			render(<App />);

			await waitFor(() => {
				// eslint-disable-next-line testing-library/no-node-access -- can't query head with screen
				const link = document.head.querySelector(
					"link[rel~='icon']"
				) as HTMLLinkElement;
				expect(link.href).toBe(
					'https://example.com/default-favicon.ico-default'
				);
			});
		});

		it('should not update the favicon if the URL is not secure', async () => {
			env.REACT_APP_FAVICON_URL_TEMPLATE =
				'http://example.com/{projectId}/{ssoAppId}/new-favicon.ico';
			render(<App />);

			await waitFor(() => {
				// eslint-disable-next-line testing-library/no-node-access -- can't query head with screen
				const link = document.querySelector("link[rel~='icon']");
				expect(link).not.toBeInTheDocument();
			});
		});

		it('should not update the favicon if the URL is not valid', async () => {
			env.REACT_APP_FAVICON_URL_TEMPLATE = 'invalid-url';
			render(<App />);

			await waitFor(() => {
				// eslint-disable-next-line testing-library/no-node-access -- can't query head with screen
				const link = document.querySelector("link[rel~='icon']");
				expect(link).not.toBeInTheDocument();
			});
		});

		it('should not update the favicon if fetch throws an error', async () => {
			env.REACT_APP_DEFAULT_FAVICON_URL =
				'https://example.com/default-favicon.ico';
			env.REACT_APP_FAVICON_URL_TEMPLATE =
				'https://example.com/{projectId}/{ssoAppId}/new-favicon.ico';
			mockFetch.mockRejectedValueOnce(new Error('test error'));

			render(<App />);

			await waitFor(() => {
				// eslint-disable-next-line testing-library/no-node-access -- can't query head with screen
				const link = document.querySelector("link[rel~='icon']");
				expect(link).not.toBeInTheDocument();
			});
		});

		it('should not update the favicon if faviconUrl is missing', async () => {
			env.REACT_APP_FAVICON_URL_TEMPLATE = '';

			render(<App />);

			await waitFor(() => {
				// eslint-disable-next-line testing-library/no-node-access -- can't query head with screen
				const link = document.querySelector("link[rel~='icon']");
				expect(link).not.toBeInTheDocument();
			});
		});

		// If the default favicon is not sanitized, it should not be updated
		it('should not update the favicon if the default favicon is not sanitized', async () => {
			env.REACT_APP_DEFAULT_FAVICON_URL = 'invalid-url';
			env.REACT_APP_FAVICON_URL_TEMPLATE = 'invalid-url';

			render(<App />);
			await waitFor(() => {
				// eslint-disable-next-line testing-library/no-node-access -- can't query head with screen
				const link = document.querySelector("link[rel~='icon']");
				expect(link).not.toBeInTheDocument();
			});
		});

		describe('federated app style favicon', () => {
			const styleFavicon = 'data:image/png;base64,AAAA';
			const contentBase = 'https://static.example.com/pages';

			beforeEach(() => {
				env.REACT_APP_DEFAULT_FAVICON_URL =
					'https://example.com/default-favicon.ico';
				env.REACT_APP_FAVICON_URL_TEMPLATE =
					'https://example.com/{projectId}/{ssoAppId}/assets/favicon.ico';
				env.REACT_APP_CONTENT_BASE_URL = contentBase;
			});

			afterEach(() => {
				delete env.REACT_APP_CONTENT_BASE_URL;
			});

			const serveStyle = (style: unknown) =>
				mockFetch.mockImplementation(async (url: string) =>
					url.endsWith('.json')
						? { ok: true, status: 200, json: async () => style }
						: { ok: false, status: 404 }
				);

			const headIcon = () =>
				// eslint-disable-next-line testing-library/no-node-access -- can't query head with screen
				(document.head.querySelector("link[rel~='icon']") as HTMLLinkElement)
					?.href;

			it('should use the default style favicon when the app has none', async () => {
				serveStyle({
					light: {
						components: {
							'descope-logo': {
								host: `--descope-fed-apps-favicon-url:url(${styleFavicon});`
							}
						}
					}
				});

				render(<App />);

				await waitFor(() => expect(headIcon()).toBe(styleFavicon));
				const styleFetches = mockFetch.mock.calls
					.map(([url]) => [url])
					.filter(([url]) => String(url).endsWith('.json'));
				expect(styleFetches).toEqual([
					[`${contentBase}/P1234567890123456789012345678901/v2-beta/theme.json`]
				]);
			});

			it('should fall back to the light style favicon in dark theme and encode the style id', async () => {
				Object.defineProperty(window, 'location', {
					value: {
						...window.location,
						search: '?sso_app_id=testSsoAppId&theme=dark&style=../x',
						pathname: '/test'
					},
					writable: true
				});
				serveStyle({
					light: {
						components: {
							logo: { '--descope-fed-apps-favicon-url': styleFavicon }
						}
					},
					dark: { components: { logo: {} } }
				});

				render(<App />);

				await waitFor(() => expect(headIcon()).toBe(styleFavicon));
				expect(mockFetch).toHaveBeenCalledWith(
					`${contentBase}/P1234567890123456789012345678901/v2-beta/..%2Fx.json`,
					expect.anything()
				);
			});

			describe('after a reload, when the flow already removed sso_app_id from the URL', () => {
				const hostingFavicon = 'data:image/png;base64,CCCC';

				beforeEach(() => {
					Object.defineProperty(window, 'location', {
						value: {
							...window.location,
							origin: 'http://localhost:3000',
							href: 'http://localhost:3000/test',
							search: '',
							pathname: '/test',
							hash: ''
						},
						writable: true
					});
					// jsdom has no navigation timing entries
					Object.defineProperty(window.performance, 'getEntriesByType', {
						value: () => [
							{ type: 'reload', name: 'http://localhost:3000/test' }
						],
						configurable: true
					});
					serveStyle({
						light: {
							components: {
								'descope-logo': {
									host: `--descope-fed-apps-favicon-url:url(${styleFavicon});--descope-flow-hosting-favicon-url:url(${hostingFavicon});`
								}
							}
						}
					});
				});

				afterEach(() => {
					Reflect.deleteProperty(window.performance, 'getEntriesByType');
					sessionStorage.clear();
				});

				// The flow web component keeps the removed params under this key
				const storeEntry = (entry: Record<string, unknown>) => {
					const projectId = 'P1234567890123456789012345678901';
					const renderedFlowId = env.DESCOPE_FLOW_ID || 'sign-up-or-in';
					sessionStorage.setItem(
						`dls_sso_query_params_${projectId}_${renderedFlowId}`,
						JSON.stringify({
							scope: {
								origin: 'http://localhost:3000',
								pathname: '/test',
								hash: '',
								projectId,
								flowId: renderedFlowId
							},
							...entry
						})
					);
				};

				const appFaviconUrl =
					'https://example.com/P1234567890123456789012345678901/testSsoAppId/assets/favicon.ico';

				it('should use the app favicon from the flow stored params', async () => {
					storeEntry({ params: { ssoAppId: 'testSsoAppId' }, ts: Date.now() });

					render(<App />);

					await waitFor(() => expect(headIcon()).toBe(styleFavicon));
					expect(mockFetch).toHaveBeenCalledWith(appFaviconUrl);
					const styleFetches = mockFetch.mock.calls.filter(([url]) =>
						String(url).endsWith('.json')
					);
					expect(styleFetches).toHaveLength(1);
				});

				it('should keep the flow hosting favicon when the stored entry has no app', async () => {
					storeEntry({ params: {}, ts: Date.now() });

					render(<App />);

					await waitFor(() => expect(headIcon()).toBe(hostingFavicon));
					expect(mockFetch).not.toHaveBeenCalledWith(appFaviconUrl);
				});

				it('should ignore a stored entry the flow does not restore', async () => {
					storeEntry({
						params: { ssoAppId: 'testSsoAppId' },
						ts: Date.now() - 11 * 60 * 1000
					});

					render(<App />);

					await waitFor(() => expect(headIcon()).toBe(hostingFavicon));
					expect(mockFetch).not.toHaveBeenCalledWith(appFaviconUrl);
				});
			});
		});

		describe('flow hosting favicon (no app)', () => {
			const styleFavicon = 'data:image/png;base64,BBBB';
			const headIcon = () =>
				// eslint-disable-next-line testing-library/no-node-access -- can't query head with screen
				(document.head.querySelector("link[rel~='icon']") as HTMLLinkElement)
					?.href;

			const contentBase = 'https://static.example.com/pages';

			beforeEach(() => {
				env.REACT_APP_DEFAULT_FAVICON_URL =
					'https://example.com/default-favicon.ico';
				env.REACT_APP_FAVICON_URL_TEMPLATE =
					'https://example.com/{projectId}/{ssoAppId}/assets/favicon.ico';
				env.REACT_APP_CONTENT_BASE_URL = contentBase;
			});

			afterEach(() => {
				delete env.REACT_APP_CONTENT_BASE_URL;
			});

			const setSearch = (search: string) =>
				Object.defineProperty(window, 'location', {
					value: { ...window.location, search, pathname: '/test' },
					writable: true
				});

			const styleJson = (logo: Record<string, string>) => ({
				ok: true,
				status: 200,
				json: async () => ({ light: { components: { logo } } })
			});

			it('should use the default style flow hosting favicon', async () => {
				setSearch('');
				mockFetch.mockResolvedValue(
					styleJson({ '--descope-flow-hosting-favicon-url': styleFavicon })
				);

				render(<App />);

				await waitFor(() => expect(headIcon()).toBe(styleFavicon));
				const styleFetches = mockFetch.mock.calls
					.map(([url]) => [url])
					.filter(([url]) => String(url).endsWith('.json'));
				expect(styleFetches).toEqual([
					[`${contentBase}/P1234567890123456789012345678901/v2-beta/theme.json`]
				]);
			});

			it('should keep the default favicon when the style has none', async () => {
				setSearch('');
				mockFetch.mockResolvedValue(styleJson({}));

				render(<App />);

				await waitFor(() =>
					expect(mockFetch).toHaveBeenCalledWith(
						expect.stringMatching(/\/theme\.json$/),
						expect.anything()
					)
				);
				// let the style download settle before checking it changed nothing
				await new Promise((resolve) => {
					setTimeout(resolve, 0);
				});
				expect(headIcon()).toBe('https://example.com/default-favicon.ico');
			});

			it('should read the flow hosting favicon of the named style', async () => {
				setSearch('?style=brand');
				mockFetch.mockResolvedValue(
					styleJson({ '--descope-flow-hosting-favicon-url': styleFavicon })
				);

				render(<App />);

				await waitFor(() => expect(headIcon()).toBe(styleFavicon));
				expect(mockFetch).toHaveBeenCalledWith(
					`${contentBase}/P1234567890123456789012345678901/v2-beta/brand.json`,
					expect.anything()
				);
			});

			it('should ignore the federated apps favicon and use the default', async () => {
				setSearch('');
				mockFetch.mockResolvedValue(
					styleJson({ '--descope-fed-apps-favicon-url': styleFavicon })
				);

				render(<App />);

				await waitFor(() =>
					expect(headIcon()).toBe('https://example.com/default-favicon.ico')
				);
			});

			it('should ignore the flow hosting favicon for an app link', async () => {
				setSearch('?sso_app_id=testSsoAppId&style=brand');
				mockFetch.mockImplementation(async (url: string) =>
					url.endsWith('.json')
						? styleJson({ '--descope-flow-hosting-favicon-url': styleFavicon })
						: { ok: false, status: 404 }
				);

				render(<App />);

				await waitFor(() =>
					expect(headIcon()).toBe('https://example.com/default-favicon.ico')
				);
			});
		});

		describe('per-app favicon by theme', () => {
			const appFavicon =
				'https://example.com/P1234567890123456789012345678901/testSsoAppId/assets/favicon.ico';
			const appDarkFavicon =
				'https://example.com/P1234567890123456789012345678901/testSsoAppId/assets/favicon-dark.ico';

			const renderWithTheme = (theme: string, existing: string[]) => {
				env.REACT_APP_DEFAULT_FAVICON_URL =
					'https://example.com/default-favicon.ico';
				env.REACT_APP_FAVICON_URL_TEMPLATE =
					'https://example.com/{projectId}/{ssoAppId}/assets/favicon.ico';
				Object.defineProperty(window, 'location', {
					value: {
						...window.location,
						search: `?sso_app_id=testSsoAppId&theme=${theme}`,
						pathname: '/test'
					},
					writable: true
				});
				mockFetch.mockImplementation(async (url: string) => ({
					ok: existing.includes(url),
					status: existing.includes(url) ? 200 : 404
				}));
				render(<App />);
			};

			const expectFavicon = async (href: string) => {
				await waitFor(() => {
					// eslint-disable-next-line testing-library/no-node-access -- can't query head with screen
					const link = document.head.querySelector(
						"link[rel~='icon']"
					) as HTMLLinkElement;
					expect(link?.href).toBe(href);
				});
			};

			it('should use the dark app favicon in dark theme', async () => {
				renderWithTheme('dark', [appFavicon, appDarkFavicon]);
				await expectFavicon(appDarkFavicon);
			});

			it('should fall back to the light app favicon in dark theme when there is no dark one', async () => {
				renderWithTheme('dark', [appFavicon]);
				await expectFavicon(appFavicon);
			});

			it('should never use the dark app favicon in light theme', async () => {
				renderWithTheme('light', [appDarkFavicon]);
				await expectFavicon('https://example.com/default-favicon.ico');
				expect(mockFetch).not.toHaveBeenCalledWith(appDarkFavicon);
			});
		});
	});

	describe('bg', () => {
		beforeEach(() => {
			jest.clearAllMocks();
			env.REACT_APP_BASE_FUNCTIONS_URL = 'https://example.com';
			env.DESCOPE_PROJECT_ID = 'P1234567890123456789012345678901';
			delete env.DESCOPE_BG;
			delete env.DESCOPE_BG_COLOR;

			Object.defineProperty(window, 'location', {
				value: {
					...window.location,
					search: '?sso_app_id=testSsoAppId',
					pathname: '/test'
				},
				writable: true
			});
		});

		it('should allow a secure image background', async () => {
			mockFetch.mockResolvedValueOnce({
				ok: true,
				status: 200
			});

			env.DESCOPE_BG = 'https://example.com/bg.png';
			render(<App />);

			expect(await screen.findByTestId('app')).toHaveStyle({
				'background-image': 'url("https://example.com/bg.png")'
			});
		});

		it('should disallow an insecure image background', async () => {
			mockFetch.mockResolvedValueOnce({
				ok: true,
				status: 200
			});

			env.DESCOPE_BG = 'http://example.com/bg.png';
			render(<App />);

			expect(await screen.findByTestId('app')).toHaveStyle({
				'background-color': 'http://example.com/bg.png' // try to interpret as color
			});
		});

		it('should clear the bg painted on <html> by index.html', async () => {
			mockFetch.mockResolvedValueOnce({
				ok: true,
				status: 200
			});

			env.DESCOPE_BG = 'red';
			document.documentElement.style.backgroundColor = 'red';
			render(<App />);

			expect(await screen.findByTestId('app')).toHaveStyle({
				'background-color': 'red'
			});
			expect(document.documentElement).not.toHaveStyle({
				'background-color': 'red'
			});
		});

		it('should allow a color name', async () => {
			mockFetch.mockResolvedValueOnce({
				ok: true,
				status: 200
			});

			env.DESCOPE_BG = 'red';
			render(<App />);

			expect(await screen.findByTestId('app')).toHaveStyle({
				'background-color': 'red'
			});
		});

		it('should allow a color hex', async () => {
			mockFetch.mockResolvedValueOnce({
				ok: true,
				status: 200
			});

			env.DESCOPE_BG = '#ff00ff';
			render(<App />);

			expect(await screen.findByTestId('app')).toHaveStyle({
				'background-color': '#ff00ff'
			});
		});

		it('should allow a color hex with old env', async () => {
			mockFetch.mockResolvedValueOnce({
				ok: true,
				status: 200
			});

			env.DESCOPE_BG_COLOR = '#ff00ff';
			render(<App />);

			expect(await screen.findByTestId('app')).toHaveStyle({
				'background-color': '#ff00ff'
			});
		});

		it('should normalize bare 6-digit hex from env (no leading #)', async () => {
			mockFetch.mockResolvedValueOnce({
				ok: true,
				status: 200
			});

			env.DESCOPE_BG = 'ff00ff';
			render(<App />);

			expect(await screen.findByTestId('app')).toHaveStyle({
				'background-color': '#ff00ff'
			});
		});

		it('should normalize bare hex from bg query param', async () => {
			mockFetch.mockResolvedValueOnce({
				ok: true,
				status: 200
			});

			Object.defineProperty(window, 'location', {
				value: {
					...window.location,
					search: '?bg=aabbcc',
					pathname: '/test'
				},
				writable: true
			});

			render(<App />);

			expect(await screen.findByTestId('app')).toHaveStyle({
				'background-color': '#aabbcc'
			});
		});

		it('should normalize bare 3-digit hex', async () => {
			mockFetch.mockResolvedValueOnce({
				ok: true,
				status: 200
			});

			env.DESCOPE_BG = 'f0a';
			render(<App />);

			expect(await screen.findByTestId('app')).toHaveStyle({
				'background-color': '#f0a'
			});
		});
	});

	describe('useOidcMfa', () => {
		beforeEach(() => {
			Object.defineProperty(window, 'location', {
				value: {
					...window.location,
					search:
						'?oidc_mfa_state=testState&oidc_mfa_id_token=testIdToken&oidc_mfa_redirect_url=https://login.microsoftonline.com/common/federation/externalauthprovider',
					pathname: '/test'
				},
				writable: true
			});

			// Mock window.history.replaceState
			window.history.replaceState = jest.fn();

			// Mock form.submit
			HTMLFormElement.prototype.submit = jest.fn();
		});

		afterEach(() => {
			// Clean up the DOM after each test
			document.body.innerHTML = '';
		});

		it('should create and submit a form with the correct parameters', () => {
			renderHook(() => useOidcMfa());

			const form = screen.getByTestId('oidc-mfa-form');
			expect(form).toBeInTheDocument();
			expect(form).toHaveAttribute(
				'action',
				'https://login.microsoftonline.com/common/federation/externalauthprovider'
			);
			expect(form).toHaveAttribute('method', 'POST');

			const stateInput = within(form).getByTestId('state');
			expect(stateInput).toBeInTheDocument();
			expect(stateInput).toHaveValue('testState');

			const idTokenInput = within(form).getByTestId('id_token', {});
			expect(idTokenInput).toBeInTheDocument();
			expect(idTokenInput).toHaveValue('testIdToken');
		});
		it('should not create form post if the URL is not approved', () => {
			Object.defineProperty(window, 'location', {
				value: {
					...window.location,
					search:
						'?oidc_mfa_state=testState&oidc_mfa_id_token=testIdToken&oidc_mfa_redirect_url=https://example.com',
					pathname: '/test'
				},
				writable: true
			});

			renderHook(() => useOidcMfa());

			expect(screen.queryByTestId('oidc-mfa-form')).not.toBeInTheDocument();
		});
	});

	describe('flow domain gate', () => {
		beforeEach(() => {
			jest.clearAllMocks();
			env.REACT_APP_DESCOPE_BASE_URL = baseUrl;
			window.location.pathname = `/${packageJson.homepage}/${validProjectId}`;
			window.location.search = '';
		});

		it('renders the flow when the domain is approved', async () => {
			mockFetch.mockResolvedValue({
				ok: true,
				json: async () => ({ success: true })
			});
			render(<App />);
			expect(await screen.findByTestId('descope-button')).toBeInTheDocument();
		});

		it('blocks the flow and shows an error when the domain is not approved', async () => {
			mockFetch.mockResolvedValue({
				ok: true,
				json: async () => ({ success: false })
			});
			render(<App />);
			await waitFor(() =>
				expect(screen.queryByTestId('descope-button')).not.toBeInTheDocument()
			);
			expect(
				await screen.findByText(/something went wrong/i)
			).toBeInTheDocument();
		});
	});
});

describe('opened as a widget popup', () => {
	const OPENER_ORIGIN = 'https://app.example.com';
	const postMessage = jest.fn();
	const close = jest.fn();

	beforeEach(() => {
		jest.clearAllMocks();
		// FlowGate checks the domain before rendering the flow; clearAllMocks
		// wipes the shared fetch mock, so re-arm it as the outer suite does.
		mockFetch.mockResolvedValue(domainApproved);
		env.REACT_APP_DESCOPE_BASE_URL = baseUrl;
		window.name = '';
		Object.defineProperty(window, 'opener', {
			value: { postMessage },
			configurable: true,
			writable: true
		});
		Object.defineProperty(window, 'close', {
			value: close,
			configurable: true,
			writable: true
		});
	});

	afterEach(() => {
		window.name = '';
	});

	const atUrl = (search: string) => {
		Object.defineProperty(window, 'location', {
			value: {
				...window.location,
				pathname: `/${packageJson.homepage}/${validProjectId}`,
				search,
				assign: jest.fn()
			},
			writable: true
		});
	};

	// The opener writes its own origin into window.name, so before anything may
	// be reported FlowGate runs two checks: it asks the backend whether the
	// project trusts that origin, and it asks the opener to echo a code back,
	// which only a page really at that origin could do.
	//
	// Only the validate-domain call is answered here; the favicon fetches keep
	// the outer suite's not-ok default.
	// Everything the popup posts except the handshake hello - that one is sent to
	// an unproven origin on purpose, and carries nothing.
	const reportsSent = () =>
		postMessage.mock.calls.filter(
			([data]: any[]) => data?.action !== 'widget-flow-hello'
		);

	const openedBy = (
		origin: string,
		{ trusted = true, echoes = true }: { trusted?: boolean; echoes?: boolean }
	) => {
		window.name = `descope-widget-flow|${origin}`;
		postMessage.mockImplementation((data: any) => {
			if (!echoes || data?.action !== 'widget-flow-hello') return;
			const event = new MessageEvent('message', {
				data: { action: 'widget-flow-hello-ack', nonce: data.nonce },
				origin
			});
			Object.defineProperty(event, 'source', { value: window.opener });
			window.dispatchEvent(event);
		});
		mockFetch.mockImplementation(async (url: string) =>
			String(url).includes('/v1/flow/validate-domain')
				? {
						ok: true,
						json: async () => ({ success: true, openerApproved: trusted })
					}
				: { ok: false }
		);
	};

	it('passes form.<key> inputs through, which is how one passkey is removed', async () => {
		atUrl(`?flow=${flowId}&form.externalId=user-1&form.credentialId=cred-9`);
		render(<App />);

		await waitFor(() =>
			expect(mockDescope).toHaveBeenCalledWith(
				expect.objectContaining({
					form: {
						userCode: '',
						externalId: 'user-1',
						credentialId: 'cred-9'
					}
				})
			)
		);
	});

	it('tells the widget and closes when the flow finishes', async () => {
		openedBy(OPENER_ORIGIN, {});
		atUrl(`?flow=${flowId}`);
		render(<App />);

		// In popup mode the flow is held back until the opener check answers.
		await waitFor(() => expect(mockDescope).toHaveBeenCalled());
		fireEvent.click(await screen.findByTestId('descope-button'));

		await waitFor(() =>
			expect(postMessage).toHaveBeenCalledWith(
				{ action: 'widget-flow-done' },
				OPENER_ORIGIN
			)
		);
		expect(close).toHaveBeenCalled();
	});

	it('reports completion BEFORE any redirect branch, so the popup closes rather than navigating', async () => {
		// saml-config has its own onSuccess branch that navigates. If the popup
		// check did not come first, that branch would win and the window would
		// go somewhere instead of closing, leaving the app waiting.
		openedBy(OPENER_ORIGIN, {});
		atUrl(`?flow=saml-config`);
		render(<App />);

		await waitFor(() => expect(mockDescope).toHaveBeenCalled());
		fireEvent.click(await screen.findByTestId('descope-button'));

		await waitFor(() => expect(postMessage).toHaveBeenCalled());
		expect(close).toHaveBeenCalled();
		expect(window.location.assign).not.toHaveBeenCalled();
	});

	it('says nothing to an opener the project does not trust', async () => {
		// Without this, any page could open us and learn from the message it
		// gets back whether the visitor has a session on this auth domain.
		openedBy('https://evil.example', { trusted: false });
		atUrl(`?flow=${flowId}`);
		render(<App />);

		await waitFor(() => expect(mockDescope).toHaveBeenCalled());
		fireEvent.click(await screen.findByTestId('descope-button'));

		await waitFor(() => expect(window.location.assign).not.toHaveBeenCalled());
		expect(reportsSent()).toHaveLength(0);
		expect(close).not.toHaveBeenCalled();
	});

	// The second half of the same leak: a hostile page claims the customer's own
	// app origin, which IS in Trusted Domains, so the backend approves it. It
	// never receives our code, so it cannot answer, and we stay silent.
	it('says nothing to an opener that claims a trusted origin but cannot prove it', async () => {
		openedBy(OPENER_ORIGIN, { trusted: true, echoes: false });
		atUrl(`?flow=${flowId}`);
		render(<App />);

		// Nobody answers the handshake here, so the flow is held for its full
		// timeout before it renders.
		await waitFor(() => expect(mockDescope).toHaveBeenCalled(), {
			timeout: 3000
		});
		fireEvent.click(await screen.findByTestId('descope-button'));

		await waitFor(() => expect(window.location.assign).not.toHaveBeenCalled());
		expect(reportsSent()).toHaveLength(0);
		expect(close).not.toHaveBeenCalled();
	});

	it('does nothing of the sort on a normal hosted login', async () => {
		// The negative test. auth-hosting is one deployment serving every
		// customer's domain, so a page that was not opened by a widget must
		// behave exactly as it did before.
		atUrl(`?flow=${flowId}`);
		render(<App />);

		fireEvent.click(await screen.findByTestId('descope-button'));

		await waitFor(() => expect(mockDescope).toHaveBeenCalled());
		expect(postMessage).not.toHaveBeenCalled();
		expect(close).not.toHaveBeenCalled();
	});
});

describe('flow hosting settings from the style', () => {
	const contentBase = 'https://static.descope.test/pages';
	const projectId = 'P1234567890123456789012345678901';

	const atSearch = (search: string) => {
		Object.defineProperty(window, 'location', {
			value: {
				href: `http://localhost:3000/test${search}`,
				pathname: '/test',
				origin: 'http://localhost:3000',
				search,
				assign: jest.fn(),
				replace: jest.fn()
			},
			writable: true
		});
	};

	const styleUrl = (styleId: string) =>
		`${contentBase}/${projectId}/v2-beta/${styleId}.json`;

	// globals.flowHosting as the style compiler publishes it: one CSS var per setting, with the
	// title and image stored by the console as quoted CSS strings
	type Settings = Record<string, unknown>;
	const flatten = (obj: Settings, path: string[] = []): [string[], unknown][] =>
		Object.entries(obj).flatMap(([key, value]) =>
			value && typeof value === 'object'
				? flatten(value as Settings, [...path, key])
				: [[[...path, key], value] as [string[], unknown]]
		);
	const QUOTED = ['title', 'image'];
	const globalsCss = (flavor: string, flowHosting: Settings, extra = '') =>
		`[data-theme=${flavor}]{${extra}${flatten(flowHosting)
			.map(([path, value]) => {
				const name = path
					.map((p) => p.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase())
					.join('-');
				const css = QUOTED.includes(path[path.length - 1])
					? JSON.stringify(value)
					: String(value);
				return `--descope-flow-hosting-${name}:${css}`;
			})
			.join(';')}}`;

	// styleId -> flavor -> the flavor's compiled globals CSS
	const serveStyles = (styles: Record<string, Record<string, string>>) => {
		mockFetch.mockImplementation(async (url: string) => {
			const styleId = Object.keys(styles).find((id) => url === styleUrl(id));
			return styleId
				? {
						ok: true,
						status: 200,
						json: async () =>
							Object.fromEntries(
								Object.entries(styles[styleId]).map(([flavor, globals]) => [
									flavor,
									{ globals, components: {} }
								])
							)
					}
				: { ok: false, status: 404 };
		});
	};
	const withDefaultStyle = (light: Settings, extra = '') =>
		serveStyles({ theme: { light: globalsCss('light', light, extra) } });

	const styleTag = () =>
		// eslint-disable-next-line testing-library/no-node-access -- the style vars live in <head>
		document.head.querySelector('style[data-flow-hosting-style]');
	const container = () => screen.findByTestId('descope-component');
	const styleFetched = (styleId = 'theme') =>
		waitFor(() =>
			expect(mockFetch).toHaveBeenCalledWith(
				styleUrl(styleId),
				expect.anything()
			)
		);

	beforeEach(() => {
		jest.clearAllMocks();
		mockFetch.mockReset();
		mockFetch.mockResolvedValue({ ok: false });
		env.REACT_APP_CONTENT_BASE_URL = contentBase;
		env.DESCOPE_PROJECT_ID = projectId;
		env.DESCOPE_FLOW_ID = 'test';
		delete env.DESCOPE_STYLE_ID;
		delete env.DESCOPE_FLOW_THEME;
		delete env.DESCOPE_BG;
		delete env.DESCOPE_BG_COLOR;
		delete env.REACT_APP_FLOW_WIDTH;
		delete env.REACT_APP_FLOW_HEIGHT;
		document.title = 'Descope';
		atSearch('');
	});

	afterAll(() => {
		delete env.REACT_APP_CONTENT_BASE_URL;
	});

	const expectDefaultLook = async () => {
		expect(await container()).toHaveClass(
			'descope-base-container',
			'descope-login-container'
		);
		expect(await container()).not.toHaveAttribute('style');
		expect(await screen.findByTestId('app')).not.toHaveAttribute('style');
		expect(document.title).toBe('Descope');
	};

	it('shows nothing until the style arrives, keeping the pre-painted background', async () => {
		let serve: (value: unknown) => void = () => {};
		mockFetch.mockImplementation((url: string) =>
			url === styleUrl('theme')
				? new Promise((resolve) => {
						serve = resolve;
					})
				: Promise.resolve({ ok: false, status: 404 })
		);
		document.documentElement.style.backgroundColor = '#123456';
		render(<App />);
		await styleFetched();
		expect(screen.queryByTestId('app')).not.toBeInTheDocument();
		// the ?bg= color index.html paints stays until the page renders
		expect(document.documentElement).toHaveStyle('background-color: #123456');

		serve({
			ok: true,
			status: 200,
			json: async () => ({
				light: {
					globals: globalsCss('light', { background: { color: '#ff00aa' } }),
					components: {}
				}
			})
		});
		expect(await screen.findByTestId('app')).toHaveStyle(
			'background-color: #ff00aa'
		);
		expect(document.documentElement).not.toHaveStyle(
			'background-color: #123456'
		);
	});

	it('keeps the page as it was when the style has no flow hosting settings', async () => {
		serveStyles({
			theme: {
				light: '[data-theme=light]{--descope-colors-primary-main:#006af5}'
			}
		});
		render(<App />);
		await styleFetched();
		await expectDefaultLook();
	});

	it('keeps the page as it was when the style cannot be fetched', async () => {
		mockFetch.mockRejectedValue(new Error('offline'));
		render(<App />);
		await styleFetched();
		await expectDefaultLook();
	});

	it('does not fetch the style when no content base url is configured', async () => {
		delete env.REACT_APP_CONTENT_BASE_URL;
		render(<App />);
		await expectDefaultLook();
		expect(mockFetch).not.toHaveBeenCalledWith(
			expect.stringContaining('/v2-beta/'),
			expect.anything()
		);
	});

	it('applies only the background when only the background is set', async () => {
		withDefaultStyle({ background: { color: '#f4f4f4' } });
		render(<App />);

		await waitFor(async () =>
			expect(await screen.findByTestId('app')).toHaveStyle({
				'background-color': '#f4f4f4'
			})
		);
		expect(await container()).toHaveClass(
			'descope-base-container',
			'descope-login-container'
		);
		expect(await container()).not.toHaveAttribute('style');
		expect(document.title).toBe('Descope');
	});

	it('applies only the width when only the width is set, keeping the shadow', async () => {
		withDefaultStyle({ container: { width: '500px' } });
		render(<App />);

		await waitFor(async () =>
			expect(await container()).toHaveStyle({ width: 'min(500px, 100dvw)' })
		);
		expect(await container()).toHaveClass('descope-base-container');
		expect(await screen.findByTestId('app')).not.toHaveAttribute('style');
	});

	it('applies an image background', async () => {
		withDefaultStyle({
			background: { image: 'https://example.com/bg.png', color: 'red' }
		});
		render(<App />);

		await waitFor(async () =>
			expect(await screen.findByTestId('app')).toHaveStyle({
				'background-image': 'url("https://example.com/bg.png")'
			})
		);
	});

	it('applies the title', async () => {
		withDefaultStyle({ title: 'Acme login' });
		render(<App />);
		await waitFor(() => expect(document.title).toBe('Acme login'));
	});

	it('decodes a title with escaped CSS characters', async () => {
		serveStyles({
			theme: {
				light: String.raw`[data-theme=light]{--descope-flow-hosting-title:"Acme\3b  Inc \7d  \22 x\22  \3c /style\3e ";--descope-flow-hosting-background-color:blue}`
			}
		});
		render(<App />);

		await waitFor(() =>
			expect(document.title).toBe('Acme; Inc } "x" </style>')
		);
		expect(await screen.findByTestId('app')).toHaveStyle({
			'background-color': 'blue'
		});
	});

	it('reads the settings after a quoted title that holds raw CSS characters', async () => {
		serveStyles({
			theme: {
				light:
					'[data-theme=light]{--descope-flow-hosting-title:"a;b}c";--descope-flow-hosting-container-width:500px}'
			}
		});
		render(<App />);

		await waitFor(() => expect(document.title).toBe('a;b}c'));
		expect(await container()).toHaveStyle({ width: 'min(500px, 100dvw)' });
	});

	it('ignores the URL params for the settings the style sets', async () => {
		atSearch(
			'?width=300px&height=400px&title=From%20URL&bg=https%3A%2F%2Fexample.com%2Fother.png'
		);
		withDefaultStyle({
			title: 'From style',
			background: { color: 'blue' },
			container: { width: '500px', height: '600px' }
		});
		render(<App />);

		await waitFor(async () =>
			expect(await container()).toHaveStyle({
				width: 'min(500px, 100dvw)',
				'min-height': 'min(600px, 100dvh)'
			})
		);
		const app = await screen.findByTestId('app');
		expect(app).toHaveStyle({ 'background-color': 'blue' });
		expect(app).not.toHaveStyle({
			'background-image': 'url("https://example.com/other.png")'
		});
		expect(document.title).toBe('From style');
	});

	it('ignores a URL bg image when the style sets a background image', async () => {
		atSearch('?bg=https%3A%2F%2Fexample.com%2Fother.png');
		withDefaultStyle({
			title: 'Styled',
			background: { image: 'https://example.com/bg.png' }
		});
		render(<App />);
		await waitFor(() => expect(document.title).toBe('Styled'));

		expect(await screen.findByTestId('app')).toHaveStyle({
			'background-image': 'url("https://example.com/bg.png")'
		});
	});

	it('falls back to the default style when the URL style is missing', async () => {
		atSearch(
			'?style=missing&title=From%20URL&bg=https%3A%2F%2Fexample.com%2Fother.png'
		);
		withDefaultStyle({ title: 'Styled', background: { color: 'blue' } });
		render(<App />);
		await styleFetched('missing');
		await waitFor(() => expect(document.title).toBe('Styled'));

		const app = await screen.findByTestId('app');
		expect(app).toHaveStyle({ 'background-color': 'blue' });
		expect(app).not.toHaveStyle({
			'background-image': 'url("https://example.com/other.png")'
		});
	});

	it('ignores URL params for a setting only the other flavor sets, without copying it', async () => {
		atSearch(
			'?theme=dark&title=From%20URL&bg=https%3A%2F%2Fexample.com%2Fother.png'
		);
		serveStyles({
			theme: {
				light: globalsCss('light', {
					title: 'Styled',
					background: { color: 'blue' }
				}),
				dark: '[data-theme=dark]{--descope-colors-primary-main:#006af5}'
			}
		});
		render(<App />);
		await styleFetched();

		const app = await screen.findByTestId('app');
		expect(app).not.toHaveAttribute('style');
		expect(document.title).toBe('Descope');
	});

	it('ignores URL params for settings the default style sets, without applying them', async () => {
		atSearch(
			'?style=brand&title=From%20URL&bg=https%3A%2F%2Fexample.com%2Fother.png&width=300px&height=400px'
		);
		serveStyles({
			brand: { light: globalsCss('light', { container: { width: '500px' } }) },
			theme: {
				light: globalsCss('light', {
					title: 'Default title',
					background: { color: 'blue' }
				})
			}
		});
		render(<App />);
		await styleFetched('brand');
		await styleFetched('theme');

		await waitFor(async () =>
			expect(await container()).toHaveStyle({
				width: 'min(500px, 100dvw)',
				'min-height': 'min(400px, 100dvh)'
			})
		);
		expect(await screen.findByTestId('app')).not.toHaveAttribute('style');
		expect(document.title).toBe('Descope');
	});

	it('ignores URL params when the URL style has no settings but the default style does', async () => {
		atSearch('?style=plain&title=From%20URL');
		serveStyles({
			plain: {
				light: '[data-theme=light]{--descope-colors-primary-main:#006af5}'
			},
			theme: { dark: globalsCss('dark', { title: 'Dark only' }) }
		});
		render(<App />);
		await styleFetched('plain');
		await styleFetched('theme');

		await screen.findByTestId('app');
		expect(document.title).toBe('Descope');
	});

	it('keeps the style size when the URL asks for the wide layout', async () => {
		atSearch('?wide=true&width=300px');
		withDefaultStyle({ title: 'Styled', container: { width: '500px' } });
		render(<App />);
		await waitFor(() => expect(document.title).toBe('Styled'));

		expect(await container()).toHaveStyle({ width: 'min(500px, 100dvw)' });
	});

	it('takes each URL param the style leaves unset', async () => {
		atSearch('?width=300px&title=From%20URL&bg=f4f4f4');
		withDefaultStyle({ container: { height: '600px' } });
		render(<App />);

		await waitFor(async () =>
			expect(await container()).toHaveStyle({
				width: 'min(300px, 100dvw)',
				'min-height': 'min(600px, 100dvh)'
			})
		);
		expect(await screen.findByTestId('app')).toHaveStyle({
			'background-color': '#f4f4f4'
		});
		expect(document.title).toBe('From URL');
	});

	it('turns the shadow off from the style', async () => {
		withDefaultStyle({ container: { shadow: 'none' } });
		render(<App />);

		await waitFor(async () =>
			expect(await container()).not.toHaveClass('descope-base-container')
		);
		expect(await container()).toHaveClass('descope-login-container');
	});

	it('ignores shadow=true in the URL when the style turns the shadow off', async () => {
		atSearch('?shadow=true');
		withDefaultStyle({ title: 'Styled', container: { shadow: 'none' } });
		render(<App />);
		await waitFor(() => expect(document.title).toBe('Styled'));

		expect(await container()).not.toHaveClass('descope-base-container');
	});

	it('ignores shadow=false in the URL when the style sets a shadow', async () => {
		atSearch('?shadow=false');
		withDefaultStyle({ title: 'Styled', container: { shadow: 'lg' } });
		render(<App />);
		await waitFor(() => expect(document.title).toBe('Styled'));

		expect(await container()).toHaveClass('descope-base-container');
	});

	it('takes shadow=false from the URL when the style sets no shadow', async () => {
		atSearch('?shadow=false');
		withDefaultStyle({ title: 'Styled' });
		render(<App />);
		await waitFor(() => expect(document.title).toBe('Styled'));

		expect(await container()).not.toHaveClass('descope-base-container');
	});

	it('loads the style shadow sizes for a shadow preset', async () => {
		const lightGlobals = globalsCss(
			'light',
			{ container: { shadow: 'lg' } },
			'--descope-shadow-wide-lg:0 10px 15px -3px;'
		);
		serveStyles({ theme: { light: lightGlobals } });
		render(<App />);

		await waitFor(() => expect(styleTag()?.textContent).toBe(lightGlobals));
		// jsdom drops var() from inline styles, so the rendered shadow is checked in a real browser
		expect(await container()).toHaveClass('descope-base-container');
		expect(await screen.findByTestId('app')).toHaveAttribute(
			'data-theme',
			'light'
		);
	});

	it('lets the style win over the deployment env', async () => {
		env.REACT_APP_FLOW_WIDTH = '100px';
		env.DESCOPE_BG = 'red';
		withDefaultStyle({
			background: { color: 'blue' },
			container: { width: '500px' }
		});
		render(<App />);

		await waitFor(async () =>
			expect(await container()).toHaveStyle({ width: 'min(500px, 100dvw)' })
		);
		expect(await screen.findByTestId('app')).toHaveStyle({
			'background-color': 'blue'
		});
	});

	it('keeps the wide layout of the SSO setup flows', async () => {
		env.DESCOPE_FLOW_ID = 'sso-config';
		withDefaultStyle({ title: 'Styled', container: { width: '500px' } });
		render(<App />);
		await waitFor(() => expect(document.title).toBe('Styled'));

		expect(await container()).toHaveClass('descope-wide-container');
		expect(await container()).not.toHaveAttribute('style');
	});

	it('ignores a wide layout in the style', async () => {
		withDefaultStyle(
			{ title: 'Styled' },
			'--descope-flow-hosting-container-wide:true;'
		);
		render(<App />);
		await waitFor(() => expect(document.title).toBe('Styled'));

		expect(await container()).toHaveClass('descope-login-container');
		expect(await container()).not.toHaveClass('descope-wide-container');
	});

	it('reads the style named in the URL, not the default style', async () => {
		atSearch('?style=brand');
		serveStyles({
			theme: { light: globalsCss('light', { background: { color: 'blue' } }) },
			brand: { light: '[data-theme=light]{--descope-colors-primary-main:#111}' }
		});
		render(<App />);
		await styleFetched('brand');
		await expectDefaultLook();
	});

	it('reads the dark flavor in dark theme', async () => {
		atSearch('?style=brand&theme=dark');
		serveStyles({
			brand: {
				light: globalsCss('light', { background: { color: 'white' } }),
				dark: globalsCss('dark', { background: { color: 'black' } })
			}
		});
		render(<App />);

		await waitFor(async () =>
			expect(await screen.findByTestId('app')).toHaveStyle({
				'background-color': 'black'
			})
		);
	});

	it('loads the style palette on the page for a palette background', async () => {
		const lightGlobals = globalsCss(
			'light',
			{ background: { color: 'var(--descope-colors-surface-highlight)' } },
			'--descope-colors-surface-highlight:#f4f5f6;'
		);
		serveStyles({ theme: { light: lightGlobals } });
		render(<App />);

		await waitFor(() => expect(styleTag()?.textContent).toBe(lightGlobals));
		// jsdom drops var() from inline styles, so the resolved color is checked in a real browser
		expect(await screen.findByTestId('app')).toHaveAttribute(
			'data-theme',
			'light'
		);
	});

	it('loads the named style palette for the dark flavor', async () => {
		atSearch('?style=brand&theme=dark');
		const darkGlobals = globalsCss(
			'dark',
			{ background: { color: 'var(--descope-colors-primary-main)' } },
			'--descope-colors-primary-main:#111111;'
		);
		serveStyles({ brand: { dark: darkGlobals } });
		render(<App />);

		await waitFor(() => expect(styleTag()?.textContent).toBe(darkGlobals));
		expect(await screen.findByTestId('app')).toHaveAttribute(
			'data-theme',
			'dark'
		);
	});

	it('does not show the other flavor background when this flavor has none', async () => {
		atSearch('?theme=dark');
		serveStyles({
			theme: {
				light: globalsCss(
					'light',
					{ background: { color: 'var(--descope-colors-primary-main)' } },
					'--descope-colors-primary-main:#111111;'
				)
			}
		});
		render(<App />);
		await styleFetched();

		expect(await screen.findByTestId('app')).not.toHaveAttribute('style');
		expect(styleTag()).toBeNull();
	});

	it('does not load the palette for a plain color', async () => {
		withDefaultStyle({ background: { color: '#f4f4f4' } });
		render(<App />);

		await waitFor(async () =>
			expect(await screen.findByTestId('app')).toHaveStyle({
				'background-color': '#f4f4f4'
			})
		);
		expect(styleTag()).toBeNull();
		expect(await screen.findByTestId('app')).not.toHaveAttribute('data-theme');
	});

	it('ignores an unknown shadow preset', async () => {
		withDefaultStyle({ container: { shadow: 'huge' } });
		const style = readFlowHostingStyle(
			[await fetchStyleJson({ projectId })],
			'light'
		);
		expect(style?.container?.shadow).toBeUndefined();
	});

	it('ignores an invalid style size', async () => {
		withDefaultStyle({ title: 'Styled', container: { width: 'calc(1px)' } });
		render(<App />);
		await waitFor(() => expect(document.title).toBe('Styled'));
		expect(await container()).not.toHaveAttribute('style');
	});
});
