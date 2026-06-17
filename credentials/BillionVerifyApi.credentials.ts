import {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class BillionVerifyApi implements ICredentialType {
	name = 'billionVerifyApi';

	displayName = 'BillionVerify API';

	documentationUrl = 'https://billionverify.com/n8n';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description:
				'Your BillionVerify API key. Create one at https://billionverify.com under Dashboard → API Keys. It starts with "sk_".',
		},
		{
			displayName: 'Base URL',
			name: 'baseUrl',
			type: 'string',
			default: 'https://api.billionverify.com',
			description: 'The BillionVerify API base URL. Leave as default unless instructed otherwise.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				'BILLIONVERIFY-API-KEY': '={{$credentials.apiKey}}',
			},
		},
	};

	// Validates the key without consuming credits: the disposable lookup is free
	// and still requires a valid API key (invalid keys return HTTP 401).
	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.baseUrl}}',
			url: '/v1/verify/disposable',
			method: 'GET',
			qs: {
				email: 'credential-check@mailinator.com',
			},
		},
	};
}
