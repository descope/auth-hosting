const WAIT_TIMEOUT_MS = 2000;
const WAIT_INTERVAL_MS = 50;

/**
 * True inside the web view of an app with a Descope mobile SDK, which defines
 * `window.descopeBridge` on the page. No URL parameter sets it. The SDK name is
 * read, not only the object, because that is what the SDK sends with the flow.
 */
const isInMobileSdk = (): boolean => {
	const { descopeBridge } = window as {
		descopeBridge?: { hostInfo?: { sdkName?: unknown } };
	};
	const sdkName = descopeBridge?.hostInfo?.sdkName;
	return typeof sdkName === 'string' && sdkName !== '';
};

/**
 * Waits a short while for the SDK. iOS defines the bridge before the page runs,
 * but Android runs its script from a page event with no promised order, and
 * SDKs before 0.18.0 only once the page finished loading.
 */
const waitForMobileSdk = (
	timeoutMs: number = WAIT_TIMEOUT_MS
): Promise<boolean> =>
	new Promise((resolve) => {
		const deadline = Date.now() + timeoutMs;
		const check = () => {
			if (isInMobileSdk()) {
				resolve(true);
			} else if (Date.now() >= deadline) {
				resolve(false);
			} else {
				setTimeout(check, WAIT_INTERVAL_MS);
			}
		};
		check();
	});

export { isInMobileSdk, waitForMobileSdk };
