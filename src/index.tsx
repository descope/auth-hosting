import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import Error from './Error';
import { getContentBaseUrl } from './utils/flowHostingStyle';

const contentBaseUrl = getContentBaseUrl();

if (contentBaseUrl) {
	localStorage.setItem('base.content.url', contentBaseUrl);
}

const root = ReactDOM.createRoot(
	document.getElementById('root') as HTMLElement
);

const routerSwitch = (page: string) => {
	switch (page) {
		case '/login/saml-error':
		case '/login/error':
			return <Error />;
		default:
			return <App />;
	}
};

root.render(
	<React.StrictMode>{routerSwitch(window.location.pathname)}</React.StrictMode>
);
