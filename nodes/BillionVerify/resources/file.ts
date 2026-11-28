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

const showFor = (operation: string[]) => ({ show: { resource: ['file'], operation } });

const JOB_STATUSES: Array<{ name: string; value: string }> = [
	{ name: 'Cancelled', value: 'cancelled' },
	{ name: 'Completed', value: 'completed' },
	{ name: 'Completed With Warning', value: 'completed_with_warning' },
	{ name: 'Failed', value: 'failed' },
	{ name: 'Merging', value: 'merging' },
	{ name: 'Paused', value: 'paused' },
	{ name: 'Pending', value: 'pending' },
	{ name: 'Preparing', value: 'preparing' },
	{ name: 'Processing', value: 'processing' },
	{ name: 'Running', value: 'running' },
];

const RESULT_FILTERS: Array<{ name: string; value: string; description: string }> = [
	{ name: 'Catch-All', value: 'catchall', description: 'Whether to include catch-all emails' },
	{
		name: 'Disposable',
		value: 'disposable',
		description: 'Whether to include disposable emails',
	},
	{ name: 'Invalid', value: 'invalid', description: 'Whether to include invalid emails' },
	{
		name: 'Risky',
		value: 'risky',
		description:
			'Whether to include risky emails (deliverable, but the domain has a confirmed abuse history). Most list-cleaning exports leave this off.',
	},
	{ name: 'Role', value: 'role', description: 'Whether to include role emails' },
	{ name: 'Unknown', value: 'unknown', description: 'Whether to include unknown emails' },
	{ name: 'Valid', value: 'valid', description: 'Whether to include valid emails' },
];

export const fileDescription: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['file'] } },
		options: [
			{
				name: 'Download Results',
				value: 'getResults',
				action: 'Download the results of a file verification job',
				description:
					'Download the results CSV of a finished job, optionally only the statuses you choose',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				action: 'Get many file verification jobs',
				description: 'List file verification jobs, newest first, optionally only one status',
			},
			{
				name: 'Get Status',
				value: 'getStatus',
				action: 'Get the status of a file verification job',
				description: 'Get the progress and counts of a job, optionally waiting until it finishes',
			},
			{
				name: 'Resume',
				value: 'resume',
				action: 'Resume a paused file verification job',
				description: 'Resume the current paused attempt of a job',
			},
			{
				name: 'Upload',
				value: 'upload',
				action: 'Upload a file for verification',
				description:
					'Upload a CSV, XLSX, or TXT file and start asynchronous verification. 1 credit per result, unknown results are free.',
			},
		],
		default: 'upload',
	},
	{
		displayName: 'Input Binary Field',
		name: 'binaryPropertyName',
		type: 'string',
		required: true,
		default: 'data',
		hint: 'The name of the input binary field that contains the file',
		description: 'CSV (.csv), Excel (.xlsx), or text (.txt, one email per line). Maximum 20 GB.',
		displayOptions: showFor(['upload']),
	},
	{
		displayName: 'Options',
		name: 'uploadOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: showFor(['upload']),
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
				displayName: 'Email Column',
				name: 'emailColumn',
				type: 'string',
				default: '',
				placeholder: 'e.g. email',
				description: 'Name of the column that holds the email addresses. Auto-detected when empty.',
			},
			{
				displayName: 'Preserve Original Columns',
				name: 'preserveOriginal',
				type: 'boolean',
				default: true,
				description: 'Whether to keep the original columns of the file in the result file',
			},
		],
	},
	{
		displayName: 'Job ID',
		name: 'jobId',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. 7143874e-21c5-43c1-96f3-2b52ea41ae6a',
		description: 'The task_id returned by the Upload operation',
		displayOptions: showFor(['getStatus', 'getResults', 'resume']),
	},
	{
		displayName: 'Wait for Completion (Seconds)',
		name: 'waitSeconds',
		type: 'number',
		typeOptions: { minValue: 0, maxValue: 90 },
		default: 0,
		description:
			'Long-polling time (0-90). The request returns as soon as the job is completed, completed with warning, failed, cancelled, or paused, or when this many seconds pass. 0 returns the current status immediately.',
		displayOptions: showFor(['getStatus']),
	},
	{
		displayName: 'Return All',
		name: 'returnAll',
		type: 'boolean',
		default: false,
		description: 'Whether to return all results or only up to a given limit',
		displayOptions: showFor(['getAll']),
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		typeOptions: { minValue: 1 },
		default: 50,
		description: 'Max number of results to return',
		displayOptions: { show: { resource: ['file'], operation: ['getAll'], returnAll: [false] } },
	},
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: showFor(['getAll']),
		options: [
			{
				displayName: 'Status',
				name: 'status',
				type: 'options',
				options: JOB_STATUSES,
				default: 'completed',
			},
		],
	},
	{
		displayName: 'Statuses to Include',
		name: 'statuses',
		type: 'multiOptions',
		options: RESULT_FILTERS,
		default: [],
		description:
			'Only return emails with these statuses. Leave empty to download the full result file.',
		displayOptions: showFor(['getResults']),
	},
	{
		displayName: 'Put Output File in Field',
		name: 'outputBinaryPropertyName',
		type: 'string',
		required: true,
		default: 'data',
		hint: 'The name of the output binary field to put the file in',
		description: 'Use the Extract from File node to turn the CSV into items',
		displayOptions: showFor(['getResults']),
	},
];

function formBoolean(value: unknown): string {
	return value ? 'true' : 'false';
}

export async function executeFile(
	this: IExecuteFunctions,
	operation: string,
	i: number,
): Promise<INodeExecutionData[]> {
	if (operation === 'upload') {
		const binaryPropertyName = this.getNodeParameter('binaryPropertyName', i) as string;
		const options = this.getNodeParameter('uploadOptions', i, {}) as IDataObject;
		const fields: Record<string, string> = {};
		if (options.checkSmtp !== undefined) fields.check_smtp = formBoolean(options.checkSmtp);
		if (options.emailColumn) fields.email_column = String(options.emailColumn);
		if (options.preserveOriginal !== undefined)
			fields.preserve_original = formBoolean(options.preserveOriginal);
		const result = await billionVerifyApiUpload.call(
			this,
			'/v1/verify/file',
			i,
			binaryPropertyName,
			fields,
		);
		return [{ json: result, pairedItem: { item: i } }];
	}

	if (operation === 'getAll') {
		const returnAll = this.getNodeParameter('returnAll', i) as boolean;
		const limit = returnAll ? Infinity : (this.getNodeParameter('limit', i) as number);
		const filters = this.getNodeParameter('filters', i, {}) as IDataObject;
		const jobs: IDataObject[] = [];
		let cursor: string | undefined;
		do {
			const qs: IDataObject = { limit: Math.min(100, limit - jobs.length) };
			if (filters.status) qs.status = filters.status;
			if (cursor) qs.cursor = cursor;
			const page = await billionVerifyApiRequest.call(this, 'GET', '/v1/verify/file', {
				qs,
				itemIndex: i,
			});
			const items = Array.isArray(page.items) ? (page.items as IDataObject[]) : [];
			jobs.push(...items);
			cursor = page.has_more && page.next_cursor ? String(page.next_cursor) : undefined;
			if (items.length === 0) break;
		} while (cursor && jobs.length < limit);
		return jobs.slice(0, limit).map((job) => ({ json: job, pairedItem: { item: i } }));
	}

	const jobId = (this.getNodeParameter('jobId', i) as string).trim();
	if (!jobId) {
		throw new NodeOperationError(this.getNode(), 'Job ID is empty', {
			itemIndex: i,
			description: 'Use the task_id returned by File > Upload.',
		});
	}

	if (operation === 'getStatus') {
		const waitSeconds = this.getNodeParameter('waitSeconds', i, 0) as number;
		const result = await billionVerifyApiRequest.call(
			this,
			'GET',
			`/v1/verify/file/${pathSegment(jobId)}`,
			{
				qs: waitSeconds > 0 ? { timeout: waitSeconds } : undefined,
				timeout: (waitSeconds + 30) * 1000,
				itemIndex: i,
			},
		);
		return [{ json: result, pairedItem: { item: i } }];
	}

	if (operation === 'getResults') {
		const statuses = this.getNodeParameter('statuses', i, []) as string[];
		const outputField = this.getNodeParameter('outputBinaryPropertyName', i) as string;
		const qs: IDataObject = {};
		for (const status of statuses) qs[status] = true;
		const binary = await billionVerifyApiDownload.call(
			this,
			`/v1/verify/file/${pathSegment(jobId)}/results`,
			`billionverify-results-${jobId}.csv`,
			{ qs, itemIndex: i, timeout: 300_000 },
		);
		return [
			{
				json: { job_id: jobId, statuses },
				binary: { [outputField]: binary },
				pairedItem: { item: i },
			},
		];
	}

	if (operation === 'resume') {
		const result = await billionVerifyApiRequest.call(
			this,
			'POST',
			`/v1/jobs/${pathSegment(jobId)}/resume`,
			{ itemIndex: i },
		);
		return [{ json: result, pairedItem: { item: i } }];
	}

	throw new NodeOperationError(this.getNode(), `Unsupported file operation: ${operation}`, {
		itemIndex: i,
	});
}
