import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
} from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import { billionVerifyApiRequest } from '../shared/transport';

const MAX_BULK_EMAILS = 50;

const showFor = (operation: string[]) => ({ show: { resource: ['email'], operation } });

export const emailDescription: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['email'] } },
		options: [
			{
				name: 'Check Disposable',
				value: 'checkDisposable',
				action: 'Check whether an email uses a disposable domain',
				description: 'Look up the domain in the disposable-domain list. Free, uses no credits.',
			},
			{
				name: 'Verify',
				value: 'verify',
				action: 'Verify an email address',
				description:
					'Verify one email address in real time. 1 credit per result, unknown results are free.',
			},
			{
				name: 'Verify Bulk',
				value: 'verifyBulk',
				action: 'Verify up to 50 email addresses',
				description:
					'Verify up to 50 email addresses in one synchronous call and output one item per email. 1 credit per result, unknown results are free.',
			},
		],
		default: 'verify',
	},
	{
		displayName: 'Email',
		name: 'email',
		type: 'string',
		placeholder: 'e.g. nathan@example.com',
		required: true,
		default: '',
		description: 'The email address to check',
		displayOptions: showFor(['verify', 'checkDisposable']),
	},
	{
		displayName: 'Emails',
		name: 'emails',
		type: 'string',
		typeOptions: { rows: 3 },
		placeholder: 'e.g. ana@example.com, li@example.org',
		required: true,
		default: '',
		description:
			'Up to 50 email addresses separated by commas, semicolons, or new lines. An expression that returns an array also works. Use the File resource for larger lists.',
		displayOptions: showFor(['verifyBulk']),
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: showFor(['verify', 'verifyBulk']),
		options: [
			{
				displayName: 'Check SMTP',
				name: 'checkSmtp',
				type: 'boolean',
				default: true,
				description:
					'Whether to run the live SMTP mailbox check. When this option is not added, the server default applies (SMTP enabled).',
			},
			{
				displayName: 'Force Refresh',
				name: 'forceRefresh',
				type: 'boolean',
				default: false,
				description:
					'Whether to skip every cache layer and run a fresh live verification. A credit is always consumed for each address.',
			},
			{
				displayName: 'Include Domain Reputation',
				name: 'includeDomainReputation',
				type: 'boolean',
				default: false,
				description:
					'Whether to also fetch the MX IP blacklist reputation when a cached result is returned. Adds a little latency.',
			},
		],
	},
];

function verifyOptions(options: IDataObject): IDataObject {
	const body: IDataObject = {};
	if (options.checkSmtp !== undefined) body.check_smtp = options.checkSmtp;
	if (options.forceRefresh !== undefined) body.force_refresh = options.forceRefresh;
	if (options.includeDomainReputation !== undefined)
		body.include_domain_reputation = options.includeDomainReputation;
	return body;
}

function parseEmails(raw: unknown): string[] {
	const values = Array.isArray(raw)
		? raw.map((value) => String(value))
		: String(raw ?? '').split(/[,;\n]/);
	return values.map((value) => value.trim()).filter((value) => value.length > 0);
}

export async function executeEmail(
	this: IExecuteFunctions,
	operation: string,
	i: number,
): Promise<INodeExecutionData[]> {
	const item = this.getInputData()[i];

	if (operation === 'verify') {
		const email = (this.getNodeParameter('email', i) as string).trim();
		const options = this.getNodeParameter('options', i, {}) as IDataObject;
		const result = await billionVerifyApiRequest.call(this, 'POST', '/v1/verify/single', {
			body: { email, ...verifyOptions(options) },
			itemIndex: i,
		});
		// Keep the incoming fields (recipient, subject, body...) so a downstream
		// send step still has them next to the verification verdict.
		return [{ json: { ...item.json, ...result }, pairedItem: { item: i } }];
	}

	if (operation === 'verifyBulk') {
		const emails = parseEmails(this.getNodeParameter('emails', i));
		if (emails.length === 0) {
			throw new NodeOperationError(this.getNode(), 'No email addresses were provided', {
				itemIndex: i,
				description: 'Enter at least one email address in the Emails field.',
			});
		}
		if (emails.length > MAX_BULK_EMAILS) {
			throw new NodeOperationError(
				this.getNode(),
				`Verify Bulk accepts at most ${MAX_BULK_EMAILS} emails per call (received ${emails.length})`,
				{
					itemIndex: i,
					description:
						'Split the list into chunks of 50, or upload the list with File > Upload for asynchronous verification.',
				},
			);
		}
		const options = this.getNodeParameter('options', i, {}) as IDataObject;
		const result = await billionVerifyApiRequest.call(this, 'POST', '/v1/verify/bulk', {
			body: { emails, ...verifyOptions(options) },
			itemIndex: i,
		});
		const results = Array.isArray(result.results) ? (result.results as IDataObject[]) : [];
		return results.map((row) => ({ json: row, pairedItem: { item: i } }));
	}

	if (operation === 'checkDisposable') {
		const email = (this.getNodeParameter('email', i) as string).trim();
		const result = await billionVerifyApiRequest.call(this, 'GET', '/v1/verify/disposable', {
			qs: { email },
			itemIndex: i,
		});
		return [{ json: { ...item.json, ...result }, pairedItem: { item: i } }];
	}

	throw new NodeOperationError(this.getNode(), `Unsupported email operation: ${operation}`, {
		itemIndex: i,
	});
}
