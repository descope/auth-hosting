import '@testing-library/jest-dom';
import React from 'react';
import { act, render, screen } from '@testing-library/react';
import FlowGate from './FlowGate';
import { confirmWidgetOpener } from '../utils/widgetPopup';

jest.mock('../utils/widgetPopup', () => {
	const actual = jest.requireActual('../utils/widgetPopup');
	return {
		...actual,
		confirmWidgetOpener: jest.fn(actual.confirmWidgetOpener)
	};
});

const baseUrl = 'https://api.descope.test';
const projectId = 'P2Sn0gttY5sY4Zu6WDGAAEJ4VTrv';

const mockFetch = jest.fn();

const answer = (status: number, body?: unknown, headers: any = {}) => ({
	ok: status >= 200 && status < 300,
	status,
	headers: { get: (name: string) => headers[name] ?? null },
	json: async () => {
		if (body === undefined) throw new SyntaxError('Unexpected token <');
		return body;
	}
});

const renderGate = (props: { baseUrl?: string; projectId?: string } = {}) =>
	render(
		<FlowGate
			baseUrl={'baseUrl' in props ? props.baseUrl : baseUrl}
			projectId={'projectId' in props ? props.projectId! : projectId}
		>
			<div data-testid="flow" />
		</FlowGate>
	);

const flush = () =>
	act(async () => {
		for (let i = 0; i < 10; i += 1) {
			// eslint-disable-next-line no-await-in-loop
			await Promise.resolve();
		}
	});

const advance = async (ms: number) => {
	await act(async () => {
		jest.advanceTimersByTime(ms);
	});
	await flush();
};

const errorScreen = () => screen.queryByText(/something went wrong/i);
const flowRendered = () => screen.queryByTestId('flow');

describe('FlowGate', () => {
	beforeEach(() => {
		mockFetch.mockReset();
		global.fetch = mockFetch;
		window.name = '';
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it('renders the flow at once when no request is sent', () => {
		renderGate({ baseUrl: undefined });
		expect(flowRendered()).toBeInTheDocument();
		expect(mockFetch).not.toHaveBeenCalled();
	});

	it('renders the flow at once when there is no project id', () => {
		renderGate({ projectId: '' });
		expect(flowRendered()).toBeInTheDocument();
		expect(mockFetch).not.toHaveBeenCalled();
	});

	it('renders nothing while the domain check is pending', async () => {
		let resolve: (value: unknown) => void = () => {};
		mockFetch.mockReturnValue(
			new Promise((r) => {
				resolve = r;
			})
		);
		renderGate();
		await flush();
		expect(flowRendered()).not.toBeInTheDocument();
		expect(errorScreen()).not.toBeInTheDocument();

		resolve(answer(200, { success: true }));
		expect(await screen.findByTestId('flow')).toBeInTheDocument();
	});

	it('renders the flow when the check succeeds', async () => {
		mockFetch.mockResolvedValue(answer(200, { success: true }));
		renderGate();
		expect(await screen.findByTestId('flow')).toBeInTheDocument();
		expect(mockFetch).toHaveBeenCalledTimes(1);
	});

	// The handshake runs alongside the check. Its failure must not undo a refusal.
	it('keeps the error screen when the opener handshake fails after a refusal', async () => {
		window.name = 'descope-widget-flow|https://app.example.test';
		const confirm = confirmWidgetOpener as jest.Mock;
		confirm.mockRejectedValueOnce(new Error('handshake failed'));
		mockFetch.mockResolvedValue(answer(200, { success: false }));
		renderGate();
		expect(await screen.findByText(/something went wrong/i)).toBeVisible();
		await flush();
		expect(confirm).toHaveBeenCalled();
		expect(errorScreen()).toBeVisible();
		expect(flowRendered()).not.toBeInTheDocument();
	});

	it.each([
		['success is false', answer(200, { success: false })],
		['success is missing', answer(200, {})],
		['the body is null', answer(200, null)],
		['a 403', answer(403, { success: false })],
		['a 405', answer(405, undefined)],
		['a 200 that is not JSON', answer(200, undefined)]
	])('shows the error screen on %s', async (_name, response) => {
		mockFetch.mockResolvedValue(response);
		renderGate();
		expect(await screen.findByText(/something went wrong/i)).toBeVisible();
		expect(flowRendered()).not.toBeInTheDocument();
	});

	it('renders the flow when the request fails', async () => {
		mockFetch.mockRejectedValue(new TypeError('Failed to fetch'));
		renderGate();
		expect(await screen.findByTestId('flow')).toBeInTheDocument();
	});

	it('renders the flow on a 500', async () => {
		mockFetch.mockResolvedValue(answer(500, { error: 'boom' }));
		renderGate();
		expect(await screen.findByTestId('flow')).toBeInTheDocument();
	});

	it('renders the flow when the check gets no answer in 10 seconds', async () => {
		jest.useFakeTimers();
		mockFetch.mockImplementation(
			(_url: string, init: RequestInit) =>
				new Promise((_resolve, reject) => {
					init.signal?.addEventListener('abort', () =>
						reject(new DOMException('aborted', 'AbortError'))
					);
				})
		);
		renderGate();
		await flush();

		await advance(9900);
		expect(flowRendered()).not.toBeInTheDocument();

		await advance(200);
		expect(flowRendered()).toBeInTheDocument();
		expect(errorScreen()).not.toBeInTheDocument();
	});

	describe('on a 429', () => {
		beforeEach(() => {
			jest.useFakeTimers();
		});

		it('retries and renders the flow when a later answer succeeds', async () => {
			mockFetch
				.mockResolvedValueOnce(answer(429, undefined))
				.mockResolvedValueOnce(answer(200, { success: true }));
			renderGate();
			await flush();
			expect(mockFetch).toHaveBeenCalledTimes(1);
			expect(flowRendered()).not.toBeInTheDocument();
			expect(errorScreen()).not.toBeInTheDocument();

			await advance(2000);
			expect(mockFetch).toHaveBeenCalledTimes(2);
			expect(flowRendered()).toBeInTheDocument();
		});

		it('waits for the Retry-After seconds', async () => {
			mockFetch
				.mockResolvedValueOnce(answer(429, undefined, { 'Retry-After': '7' }))
				.mockResolvedValueOnce(answer(200, { success: true }));
			renderGate();
			await flush();

			await advance(6900);
			expect(mockFetch).toHaveBeenCalledTimes(1);
			expect(flowRendered()).not.toBeInTheDocument();

			await advance(200);
			expect(mockFetch).toHaveBeenCalledTimes(2);
			expect(flowRendered()).toBeInTheDocument();
		});

		it('shows the error screen, never the flow, when it keeps answering 429', async () => {
			mockFetch.mockResolvedValue(answer(429, undefined));
			renderGate();
			await flush();

			// 100 s is past the retry budget.
			for (let i = 0; i < 100; i += 1) {
				// eslint-disable-next-line no-await-in-loop
				await advance(1000);
				expect(flowRendered()).not.toBeInTheDocument();
			}
			expect(mockFetch.mock.calls.length).toBeGreaterThan(1);
			expect(screen.getByText(/something went wrong/i)).toBeVisible();

			const calls = mockFetch.mock.calls.length;
			await advance(60000);
			expect(mockFetch).toHaveBeenCalledTimes(calls);
		});

		it('stops retrying when unmounted', async () => {
			mockFetch.mockResolvedValue(answer(429, undefined));
			const { unmount } = renderGate();
			await flush();
			expect(mockFetch).toHaveBeenCalledTimes(1);

			unmount();
			await advance(100000);
			expect(mockFetch).toHaveBeenCalledTimes(1);
		});
	});
});
