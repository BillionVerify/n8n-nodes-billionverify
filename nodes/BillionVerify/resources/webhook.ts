import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
	INodePropertyOptions,
} from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import { billionVerifyApiRequest, pathSegment } from '../shared/transport';

/** Events accepted by POST /v1/webhooks, from the public API contract. */
export const WEBHOOK_EVENTS: INodePropertyOptions[] = [
	{
		name: 'Domain Search Batch Completed',
		value: 'domain_search.batch_completed',
		description:
			'A batch domain search ended: completed, completed with warning, or failed (see data.status)',
	},
	{
		name: 'Domain Search Completed',
		value: 'domain_search.completed',
		description:
			'A domain search ended: completed, completed with warning, or failed (see data.status)',
	},
	{
		name: 'File Completed',
		value: 'file.completed',
		description: 'A file verification job completed successfully',
	},
	{ name: 'File Failed', value: 'file.failed', description: 'A file verification job failed' },
];

const showFor = (operation: string[]) => ({ show: { resource: ['webhook'], operation } });

export const webhookDescription: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['webhook'] } },
		options: [
			{
				name: 'Create',
				value: 'create',
				action: 'Create a webhook',
				description:
					'Register an HTTPS URL for file job and domain search events. The signing secret is returned only once, in this response.',
			},
			{
				name: 'Delete',
				value: 'delete',
				action: 'Delete a webhook',
				description: 'Delete a webhook by ID',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				action: 'Get many webhooks',
				description: 'List the webhooks of the account (secrets are not included)',
			},
		],
		default: 'create',
	},
	{
		displayName: 'URL',
		name: 'url',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. https://your-app.com/webhooks/billionverify',
		description: 'HTTPS URL that receives the event notifications',
		displayOptions: showFor(['create']),
	},
	{
		displayName: 'Events',
		name: 'events',
		type: 'multiOptions',
		required: true,
		options: WEBHOOK_EVENTS,
		default: ['file.completed', 'file.failed'],
		description: 'Events to subscribe to',
		displayOptions: showFor(['create']),
	},
	{
		displayName: 'Webhook ID',
		name: 'webhookId',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. 673f3bff-81ea-4730-9cef-af1eb7f134bf',
		displayOptions: showFor(['delete']),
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
		displayOptions: { show: { resource: ['webhook'], operation: ['getAll'], returnAll: [false] } },
	},
];

export async function executeWebhook(
	this: IExecuteFunctions,
	operation: string,
	i: number,
): Promise<INodeExecutionData[]> {
	if (operation === 'create') {
		const url = (this.getNodeParameter('url', i) as string).trim();
		const events = this.getNodeParameter('events', i) as string[];
		if (!url.startsWith('https://')) {
			throw new NodeOperationError(this.getNode(), 'The webhook URL must start with https://', {
				itemIndex: i,
				description: 'BillionVerify only delivers webhooks to HTTPS URLs.',
			});
		}
		if (events.length === 0) {
			throw new NodeOperationError(this.getNode(), 'Select at least one event', { itemIndex: i });
		}
		const result = await billionVerifyApiRequest.call(this, 'POST', '/v1/webhooks', {
			body: { url, events },
			itemIndex: i,
		});
		return [{ json: result, pairedItem: { item: i } }];
	}

	if (operation === 'getAll') {
		const returnAll = this.getNodeParameter('returnAll', i) as boolean;
		const result = await billionVerifyApiRequest.call(this, 'GET', '/v1/webhooks', {
			itemIndex: i,
		});
		let webhooks = Array.isArray(result.webhooks) ? (result.webhooks as IDataObject[]) : [];
		if (!returnAll) webhooks = webhooks.slice(0, this.getNodeParameter('limit', i) as number);
		return webhooks.map((webhook) => ({ json: webhook, pairedItem: { item: i } }));
	}

	if (operation === 'delete') {
		const webhookId = (this.getNodeParameter('webhookId', i) as string).trim();
		const result = await billionVerifyApiRequest.call(
			this,
			'DELETE',
			`/v1/webhooks/${pathSegment(webhookId)}`,
			{ itemIndex: i },
		);
		return [{ json: result, pairedItem: { item: i } }];
	}

	throw new NodeOperationError(this.getNode(), `Unsupported webhook operation: ${operation}`, {
		itemIndex: i,
	});
}
