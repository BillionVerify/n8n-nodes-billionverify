import {
	IExecuteFunctions,
	IDataObject,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	NodeConnectionType,
	NodeApiError,
	IHttpRequestMethods,
	IHttpRequestOptions,
} from 'n8n-workflow';

export class BillionVerify implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'BillionVerify',
		name: 'billionVerify',
		icon: 'file:billionverify.svg',
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"]}}',
		description: 'Verify email addresses and clean lists with BillionVerify',
		defaults: {
			name: 'BillionVerify',
		},
		// Allow AI Agents to call this node as a tool.
		usableAsTool: true,
		inputs: ['main'] as [NodeConnectionType],
		outputs: ['main'] as [NodeConnectionType],
		credentials: [
			{
				name: 'billionVerifyApi',
				required: true,
			},
		],
		requestDefaults: {
			baseURL: '={{$credentials.baseUrl}}',
			headers: {
				'Content-Type': 'application/json',
			},
		},
		properties: [
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'Verify Email',
						value: 'verify',
						action: 'Verify a single email address',
						description: 'Validate one email address in real time (uses 1 credit)',
					},
					{
						name: 'Verify Emails (Bulk)',
						value: 'verifyBulk',
						action: 'Verify a batch of up to 50 email addresses',
						description: 'Validate up to 50 email addresses in one synchronous call',
					},
					{
						name: 'Check Disposable',
						value: 'checkDisposable',
						action: 'Check whether an email uses a disposable domain',
						description: 'Detect disposable/temporary email domains (free, no credits)',
					},
				],
				default: 'verify',
			},

			// ---------------------------------------------------------------
			//         operation: verify (single)
			// ---------------------------------------------------------------
			{
				displayName: 'Email',
				name: 'email',
				type: 'string',
				required: true,
				default: '',
				placeholder: 'name@example.com',
				description: 'The email address to verify',
				displayOptions: {
					show: {
						operation: ['verify', 'checkDisposable'],
					},
				},
			},

			// ---------------------------------------------------------------
			//         operation: verifyBulk
			// ---------------------------------------------------------------
			{
				displayName: 'Emails',
				name: 'emails',
				type: 'string',
				required: true,
				default: '',
				placeholder: 'a@example.com, b@example.com',
				description:
					'Comma-separated list of email addresses (max 50). For larger lists use the file verification API.',
				displayOptions: {
					show: {
						operation: ['verifyBulk'],
					},
				},
			},

			// ---------------------------------------------------------------
			//         shared options for verify + verifyBulk
			// ---------------------------------------------------------------
			{
				displayName: 'Additional Options',
				name: 'additionalOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: {
					show: {
						operation: ['verify', 'verifyBulk'],
					},
				},
				options: [
					{
						displayName: 'Check SMTP',
						name: 'check_smtp',
						type: 'boolean',
						default: true,
						description:
							'Whether to perform a live SMTP mailbox check for higher accuracy. Leave on for best results.',
					},
					{
						displayName: 'Include Domain Reputation',
						name: 'include_domain_reputation',
						type: 'boolean',
						default: false,
						description: 'Whether to include MX IP blacklist/reputation data in the result',
					},
					{
						displayName: 'Force Refresh',
						name: 'force_refresh',
						type: 'boolean',
						default: false,
						description:
							'Whether to bypass all caches and re-verify from scratch (single verify only, always charges 1 credit)',
						displayOptions: {
							show: {
								'/operation': ['verify'],
							},
						},
					},
				],
			},
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];
		const operation = this.getNodeParameter('operation', 0) as string;

		for (let i = 0; i < items.length; i++) {
			try {
				let requestOptions: IHttpRequestOptions;

				if (operation === 'verify') {
					const email = this.getNodeParameter('email', i) as string;
					const options = this.getNodeParameter('additionalOptions', i, {}) as IDataObject;
					const body: IDataObject = { email };
					if (options.check_smtp !== undefined) body.check_smtp = options.check_smtp;
					if (options.include_domain_reputation !== undefined)
						body.include_domain_reputation = options.include_domain_reputation;
					if (options.force_refresh !== undefined) body.force_refresh = options.force_refresh;

					requestOptions = {
						method: 'POST' as IHttpRequestMethods,
						url: '/v1/verify',
						body,
						json: true,
					};
				} else if (operation === 'verifyBulk') {
					const rawEmails = this.getNodeParameter('emails', i) as string;
					const emails = rawEmails
						.split(',')
						.map((e) => e.trim())
						.filter((e) => e.length > 0);

					if (emails.length === 0) {
						throw new NodeApiError(this.getNode(), {
							message: 'No emails provided for bulk verification',
						});
					}
					if (emails.length > 50) {
						throw new NodeApiError(this.getNode(), {
							message: `Bulk verification accepts at most 50 emails per call (received ${emails.length}). Use the file verification API for larger lists.`,
						});
					}

					const options = this.getNodeParameter('additionalOptions', i, {}) as IDataObject;
					const body: IDataObject = { emails };
					if (options.check_smtp !== undefined) body.check_smtp = options.check_smtp;
					if (options.include_domain_reputation !== undefined)
						body.include_domain_reputation = options.include_domain_reputation;

					requestOptions = {
						method: 'POST' as IHttpRequestMethods,
						url: '/v1/batch',
						body,
						json: true,
					};
				} else {
					// checkDisposable
					const email = this.getNodeParameter('email', i) as string;
					requestOptions = {
						method: 'GET' as IHttpRequestMethods,
						url: '/v1/verify/disposable',
						qs: { email },
						json: true,
					};
				}

				const response = (await this.helpers.httpRequestWithAuthentication.call(
					this,
					'billionVerifyApi',
					requestOptions,
				)) as IDataObject;

				// Unwrap the standard { success, code, message, data } envelope.
				const payload = (response.data ?? response) as IDataObject;

				if (operation === 'verifyBulk' && Array.isArray(payload.results)) {
					for (const result of payload.results as IDataObject[]) {
						returnData.push({
							json: result,
							pairedItem: { item: i },
						});
					}
				} else {
					returnData.push({
						json: payload,
						pairedItem: { item: i },
					});
				}
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({
						json: { error: (error as Error).message },
						pairedItem: { item: i },
					});
					continue;
				}
				throw error;
			}
		}

		return [returnData];
	}
}
