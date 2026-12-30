import '@testing-library/jest-dom';
import React from 'react';
import { act, render, screen } from '@testing-library/react';
import FlowGate from './FlowGate';

const mockFetch = jest.fn();
global.fetch = mockFetch;

const setBridge = (bridge?: unknown) => {
	(window as { descopeBridge?: unknown }).descopeBridge = bridge;
};
const bridge = { hostInfo: { sdkName: 'android' } };

// Lets the answer and the timers of the next ms run
const pass = (ms: number) =>
	act(async () => {
		for (let i = 0; i < 5; i += 1) {
			// eslint-disable-next-line no-await-in-loop
			await Promise.resolve();
		}
		jest.advanceTimersByTime(ms);
	});

const renderGate = async (answer: Record<string, unknown>) => {
	mockFetch.mockResolvedValue({ ok: true, json: async () => answer });
	render(
		<FlowGate baseUrl="https://api.descope.test" projectId="P123">
			<div data-testid="flow" />
		</FlowGate>
	);
	await pass(0);
};

const expectFlow = () => {
	expect(screen.getByTestId('flow')).toBeInTheDocument();
	expect(screen.queryByText(/something went wrong/i)).not.toBeInTheDocument();
};
const expectBlocked = () => {
	expect(screen.queryByTestId('flow')).not.toBeInTheDocument();
	expect(screen.getByText(/something went wrong/i)).toBeInTheDocument();
};
const expectNothing = () => {
	expect(screen.queryByTestId('flow')).not.toBeInTheDocument();
	expect(screen.queryByText(/something went wrong/i)).not.toBeInTheDocument();
};

describe('FlowGate', () => {
	beforeEach(() => {
		jest.useFakeTimers();
		mockFetch.mockReset();
		window.name = '';
		setBridge();
	});

	afterEach(() => {
		jest.useRealTimers();
		setBridge();
	});

	describe.each([
		['in a browser', undefined],
		['inside a mobile app', bridge]
	])('a project without allowedInMobileApp, %s', (_, value) => {
		beforeEach(() => setBridge(value));

		it('shows the flow when it is allowed', async () => {
			await renderGate({ success: true, openerApproved: false });
			expectFlow();
			expect(jest.getTimerCount()).toBe(0);
		});

		// also the answer of a backend that does not know the field yet
		it('blocks at once when it is refused', async () => {
			await renderGate({ success: false, openerApproved: false });
			expectBlocked();
			expect(jest.getTimerCount()).toBe(0);
		});

		it('sends the same single request', async () => {
			await renderGate({ success: true });
			expect(mockFetch).toHaveBeenCalledTimes(1);
			expect(mockFetch).toHaveBeenCalledWith(
				'https://api.descope.test/v1/flow/validate-domain',
				{
					method: 'POST',
					headers: {
						Authorization: 'Bearer P123',
						'x-descope-project-id': 'P123',
						'x-descope-auth-hosting': '1'
					}
				}
			);
		});
	});

	describe('an unclaimed anonymous project', () => {
		const answer = { success: false, allowedInMobileApp: true };

		it('shows the flow inside a mobile app', async () => {
			setBridge(bridge);
			await renderGate(answer);
			expectFlow();
			expect(mockFetch).toHaveBeenCalledTimes(1);
		});

		it('shows nothing and then blocks in a browser', async () => {
			await renderGate(answer);
			expectNothing();
			await pass(2100);
			expectBlocked();
		});

		it('waits for a mobile SDK that defines its bridge late', async () => {
			await renderGate(answer);
			await pass(500);
			expectNothing();
			setBridge(bridge);
			await pass(100);
			expectFlow();
			await pass(5000);
			expectFlow();
		});

		it.each([[{}], [{ hostInfo: {} }], ['text']])(
			'does not take %j for a mobile SDK',
			async (value) => {
				setBridge(value);
				await renderGate(answer);
				await pass(2100);
				expectBlocked();
			}
		);

		it.each([['true'], [1], [false], [null]])(
			'blocks at once when the field is %j',
			async (allowedInMobileApp) => {
				setBridge(bridge);
				await renderGate({ success: false, allowedInMobileApp });
				expectBlocked();
			}
		);
	});
});
