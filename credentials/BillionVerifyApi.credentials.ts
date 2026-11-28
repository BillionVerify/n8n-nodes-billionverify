import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	Icon,
	INodeProperties,
} from 'n8n-workflow';

export class BillionVerifyApi implements ICredentialType {
	name = 'billionVerifyApi';

	displayName = 'BillionVerify API';

	icon: Icon = {
		light: 'file:../icons/billionverify.svg',
		dark: 'file:../icons/billionverify.dark.svg',
	};

	documentationUrl = 'https://github.com/BillionVerify/n8n-nodes-billionverify#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description:
				'Your BillionVerify API key. Create one in the BillionVerify dashboard under API Keys.',
		},
		{
			displayName: 'Base URL',
			name: 'baseUrl',
			type: 'string',
			default: 'https://api.billionverify.com',
			description:
				'The BillionVerify API base URL. Keep the default unless support tells you otherwise.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				'BV-API-KEY': '={{$credentials.apiKey}}',
			},
		},
	};

	// GET /v1/credits needs a valid key and never consumes credits.
	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.baseUrl}}',
			url: '/v1/credits',
			method: 'GET',
		},
	};
}
