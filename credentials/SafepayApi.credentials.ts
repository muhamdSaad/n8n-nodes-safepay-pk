import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	Icon,
	INodeProperties,
} from 'n8n-workflow';

export class SafepayApi implements ICredentialType {
	name = 'safepayApi';

	displayName = 'Safepay API';

	icon: Icon = {
		light: 'file:../nodes/Safepay/safepay.svg',
		dark: 'file:../nodes/Safepay/safepay.dark.svg',
	};

	documentationUrl = 'https://safepay-docs.netlify.app/build-your-integration/express-checkout/';

	properties: INodeProperties[] = [
		{
			displayName: 'Environment',
			name: 'environment',
			type: 'options',
			options: [
				{ name: 'Production', value: 'production' },
				{ name: 'Sandbox', value: 'sandbox' },
			],
			default: 'sandbox',
		},
		{
			displayName: 'API Key (Public)',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
		},
		{
			displayName: 'Secret Key',
			name: 'secretKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
		},
		{
			displayName: 'Webhook Shared Secret',
			name: 'webhookSecret',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			description: 'Only needed for the Safepay Trigger node',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				'X-SFPY-MERCHANT-SECRET': '={{$credentials.secretKey}}',
			},
		},
	};

	// Checks the secret key by asking for a short-lived token
	test: ICredentialTestRequest = {
		request: {
			baseURL:
				'={{$credentials.environment === "production" ? "https://api.getsafepay.com" : "https://sandbox.api.getsafepay.com"}}',
			url: '/client/passport/v1/token',
			method: 'POST',
		},
	};
}
