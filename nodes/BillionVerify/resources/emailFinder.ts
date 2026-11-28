import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
} from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import {
	billionVerifyApiDownload,
	billionVerifyApiRequest,
	billionVerifyApiUpload,
	pathSegment,
} from '../shared/transport';

const showFor = (operation: string[]) => ({ show: { resource: ['emailFinder'], operation } });

const BATCH_STATUSES = [
	{ name: 'Cancelled', value: 'cancelled' },
	{ name: 'Completed', value: 'completed' },
	{ name: 'Completed With Warning', value: 'completed_with_warning' },
	{ name: 'Failed', value: 'failed' },
	{ name: 'Queued', value: 'queued' },
	{ name: 'Running', value: 'running' },
];

const MAX_PAGES_DESCRIPTION =
	'Run a single sitemap-wide pass truncated at this many pages instead of the default crawl (12 pages, then 64). Does not change the price; each page adds about 2.5-3 seconds.';

export const emailFinderDescription: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['emailFinder'] } },
		options: [
			{
				name: 'Create Batch Search',
				value: 'createBatch',
				action: 'Create a batch domain search',
				description:
					'Upload a CSV of domains. 5 credits per returned email; max emails x 5 credits are held per row while it runs.',
			},
			{
				name: 'Download Batch Results',
				value: 'getBatchResults',
				action: 'Download the results of a batch domain search',
				description: 'Download the results CSV (one row per returned email) of a finished batch',
			},
			{
				name: 'Get Batch Search',
				value: 'getBatch',
				action: 'Get a batch domain search',
				description: 'Get the status, progress, and credits charged of a batch',
			},
			{
				name: 'Get Domain Search',
				value: 'getDomainSearch',
				action: 'Get a domain search',
				description: 'Get the status and, once finished, the emails found by a domain search',
			},
			{
				name: 'Get Many Batch Searches',
				value: 'getManyBatches',
				action: 'Get many batch domain searches',
				description: 'List batch domain searches',
			},
			{
				name: 'Search Domain',
				value: 'searchDomain',
				action: 'Search a domain for emails',
				description:
					'Start an asynchronous search for the emails published on a company site. 5 credits per returned email, 0 when nothing is returned.',
			},
		],
		default: 'searchDomain',
	},

	// Search Domain
	{
		displayName: 'Domain',
		name: 'domain',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. example.com',
		description: 'The company domain to search',
		displayOptions: showFor(['searchDomain']),
	},
	{
		displayName: 'Max Emails',
		name: 'maxEmails',
		type: 'number',
		required: true,
		typeOptions: { minValue: 1, maxValue: 200 },
		default: 10,
		description:
			'Maximum number of emails to return (1-200). This is the hard cap on the bill: at most Max Emails x 5 credits.',
		displayOptions: showFor(['searchDomain']),
	},
	{
		displayName: 'Options',
		name: 'searchOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: showFor(['searchDomain']),
		options: [
			{
				displayName: 'Include Role-Based Emails',
				name: 'includeRoleBased',
				type: 'boolean',
				default: true,
				description:
					'Whether to return role addresses such as info@ or sales@. When off they are dropped before they are returned or billed.',
			},
			{
				displayName: 'Max Pages',
				name: 'maxPages',
				type: 'number',
				typeOptions: { minValue: 1, maxValue: 2000 },
				default: 100,
				description: MAX_PAGES_DESCRIPTION,
			},
		],
	},

	// Get Domain Search
	{
		displayName: 'Search ID',
		name: 'searchId',
		type: 'string',
		required: true,
		default: '',
		description: 'The search_id returned by Search Domain',
		displayOptions: showFor(['getDomainSearch']),
	},

	// Create Batch Search
	{
		displayName: 'Input Binary Field',
		name: 'binaryPropertyName',
		type: 'string',
		required: true,
		default: 'data',
		hint: 'The name of the input binary field that contains the CSV of domains',
		description:
			'CSV with a domain column (a header such as Domain, Website, URL, or Site) or a single column without a header. Up to 200,000 rows and 64 MiB; duplicate domains run once.',
		displayOptions: showFor(['createBatch']),
	},
	{
		displayName: 'Options',
		name: 'batchOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: showFor(['createBatch']),
		options: [
			{
				displayName: 'Domain Column',
				name: 'domainColumn',
				type: 'string',
				default: '',
				placeholder: 'e.g. Company Website',
				description: 'Header of the column that holds the domains. Auto-detected when empty.',
			},
			{
				displayName: 'Include Role-Based Emails',
				name: 'includeRoleBased',
				type: 'boolean',
				default: true,
				description: 'Whether to return role addresses such as info@ or sales@',
			},
			{
				displayName: 'Max Emails per Domain',
				name: 'maxEmails',
				type: 'number',
				typeOptions: { minValue: 1, maxValue: 200 },
				default: 200,
				description:
					'Maximum emails returned per domain (1-200). Max Emails x 5 credits are held before each row runs.',
			},
			{
				displayName: 'Max Pages',
				name: 'maxPages',
				type: 'number',
				typeOptions: { minValue: 1, maxValue: 2000 },
				default: 100,
				description: MAX_PAGES_DESCRIPTION,
			},
		],
	},

	// Get Batch Search / Download Batch Results
	{
		displayName: 'Batch ID',
		name: 'batchId',
		type: 'string',
		required: true,
		default: '',
		description: 'The batch_id returned by Create Batch Search',
		displayOptions: showFor(['getBatch', 'getBatchResults']),
	},
	{
		displayName: 'Put Output File in Field',
		name: 'outputBinaryPropertyName',
		type: 'string',
		required: true,
		default: 'data',
		hint: 'The name of the output binary field to put the file in',
		description:
			'The API answers 409 until the batch has finished. Use the Extract from File node to turn the CSV into items.',
		displayOptions: showFor(['getBatchResults']),
	},

	// Get Many Batch Searches
	{
		displayName: 'Return All',
		name: 'returnAll',
		type: 'boolean',
		default: false,
		description: 'Whether to return all results or only up to a given limit',
		displayOptions: showFor(['getManyBatches']),
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		typeOptions: { minValue: 1 },
		default: 50,
		description: 'Max number of results to return',
		displayOptions: {
			show: { resource: ['emailFinder'], operation: ['getManyBatches'], returnAll: [false] },
		},
	},
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: showFor(['getManyBatches']),
		options: [
			{
				displayName: 'Status',
				name: 'status',
				type: 'options',
				options: BATCH_STATUSES,
				default: 'completed',
			},
		],
	},
];

function requiredId(this: IExecuteFunctions, name: string, label: string, i: number): string {
	const value = (this.getNodeParameter(name, i) as string).trim();
	if (!value) {
		throw new NodeOperationError(this.getNode(), `${label} is empty`, { itemIndex: i });
	}
	return value;
}

export async function executeEmailFinder(
	this: IExecuteFunctions,
	operation: string,
	i: number,
): Promise<INodeExecutionData[]> {
	if (operation === 'searchDomain') {
		const domain = (this.getNodeParameter('domain', i) as string).trim();
		const maxEmails = this.getNodeParameter('maxEmails', i) as number;
		const options = this.getNodeParameter('searchOptions', i, {}) as IDataObject;
		const body: IDataObject = { domain, max_emails: maxEmails };
		if (options.includeRoleBased !== undefined) body.include_role_based = options.includeRoleBased;
		if (options.maxPages !== undefined) body.max_pages = options.maxPages;
		const result = await billionVerifyApiRequest.call(this, 'POST', '/v1/domain/search', {
			body,
			itemIndex: i,
		});
		return [{ json: result, pairedItem: { item: i } }];
	}

	if (operation === 'getDomainSearch') {
		const searchId = requiredId.call(this, 'searchId', 'Search ID', i);
		const result = await billionVerifyApiRequest.call(
			this,
			'GET',
			`/v1/domain/search/${pathSegment(searchId)}`,
			{ itemIndex: i },
		);
		return [{ json: result, pairedItem: { item: i } }];
	}

	if (operation === 'createBatch') {
		const binaryPropertyName = this.getNodeParameter('binaryPropertyName', i) as string;
		const options = this.getNodeParameter('batchOptions', i, {}) as IDataObject;
		const fields: Record<string, string> = {};
		if (options.maxEmails !== undefined) fields.max_emails = String(options.maxEmails);
		if (options.includeRoleBased !== undefined)
			fields.include_role_based = options.includeRoleBased ? 'true' : 'false';
		if (options.maxPages !== undefined) fields.max_pages = String(options.maxPages);
		if (options.domainColumn)
			fields.column_map = JSON.stringify({ domain: String(options.domainColumn) });
		const result = await billionVerifyApiUpload.call(
			this,
			'/v1/domain/search/batch',
			i,
			binaryPropertyName,
			fields,
		);
		return [{ json: result, pairedItem: { item: i } }];
	}

	if (operation === 'getBatch') {
		const batchId = requiredId.call(this, 'batchId', 'Batch ID', i);
		const result = await billionVerifyApiRequest.call(
			this,
			'GET',
			`/v1/domain/search/batch/${pathSegment(batchId)}`,
			{ itemIndex: i },
		);
		return [{ json: result, pairedItem: { item: i } }];
	}

	if (operation === 'getBatchResults') {
		const batchId = requiredId.call(this, 'batchId', 'Batch ID', i);
		const outputField = this.getNodeParameter('outputBinaryPropertyName', i) as string;
		const binary = await billionVerifyApiDownload.call(
			this,
			`/v1/domain/search/batch/${pathSegment(batchId)}/results`,
			`billionverify-domain-search-${batchId}.csv`,
			{ itemIndex: i, timeout: 300_000 },
		);
		return [
			{ json: { batch_id: batchId }, binary: { [outputField]: binary }, pairedItem: { item: i } },
		];
	}

	if (operation === 'getManyBatches') {
		const returnAll = this.getNodeParameter('returnAll', i) as boolean;
		const limit = returnAll ? Infinity : (this.getNodeParameter('limit', i) as number);
		const filters = this.getNodeParameter('filters', i, {}) as IDataObject;
		const batches: IDataObject[] = [];
		let cursor: string | undefined;
		do {
			const qs: IDataObject = { limit: Math.min(100, limit - batches.length) };
			if (filters.status) qs.status = filters.status;
			if (cursor) qs.cursor = cursor;
			const page = await billionVerifyApiRequest.call(this, 'GET', '/v1/domain/search/batch', {
				qs,
				itemIndex: i,
			});
			const items = Array.isArray(page.items) ? (page.items as IDataObject[]) : [];
			batches.push(...items);
			cursor = page.has_more && page.next_cursor ? String(page.next_cursor) : undefined;
			if (items.length === 0) break;
		} while (cursor && batches.length < limit);
		return batches.slice(0, limit).map((batch) => ({ json: batch, pairedItem: { item: i } }));
	}

	throw new NodeOperationError(this.getNode(), `Unsupported email finder operation: ${operation}`, {
		itemIndex: i,
	});
}
