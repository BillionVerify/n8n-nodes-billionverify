import { createHmac, timingSafeEqual } from 'crypto';
import type {
	IDataObject,
	IHookFunctions,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { WEBHOOK_EVENTS } from '../BillionVerify/resources/webhook';
import {
	billionVerifyApiRequest,
	CREDENTIAL_NAME,
	pathSegment,
} from '../BillionVerify/shared/transport';

/** Deliveries signed more than this long ago (or ahead) are rejected to limit replays. */
const MAX_TIMESTAMP_SKEW_SECONDS = 300;

function sameEvents(a: unknown, b: string[]): boolean {
	if (!Array.isArray(a) || a.length !== b.length) return false;
	const set = new Set(a.map(String));
	return b.every((event) => set.has(event));
}

function parseTimestampSeconds(value: string): number {
	const trimmed = value.trim();
	if (/^\d+(\.\d+)?$/.test(trimmed)) {
		const numeric = Number(trimmed);
		return numeric > 1e12 ? numeric / 1000 : numeric;
	}
	return Date.parse(trimmed) / 1000;
}

/**
 * Verifies `X-Webhook-Signature: sha256=<hex>` = HMAC-SHA256(secret, `${timestamp}.${rawBody}`)
 * as described in the BillionVerify API contract.
 */
export function verifyBillionVerifySignature(
	secret: string,
	timestamp: string,
	rawBody: Buffer,
	signatureHeader: string,
): boolean {
	const provided = signatureHeader.trim().replace(/^sha256=/i, '');
	if (!/^[0-9a-f]+$/i.test(provided)) return false;
	const expected = createHmac('sha256', secret)
		.update(Buffer.concat([Buffer.from(`${timestamp}.`), rawBody]))
		.digest('hex');
	const providedBuffer = Buffer.from(provided.toLowerCase(), 'hex');
	const expectedBuffer = Buffer.from(expected, 'hex');
	return (
		providedBuffer.length === expectedBuffer.length &&
		timingSafeEqual(providedBuffer, expectedBuffer)
	);
}

export class BillionVerifyTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'BillionVerify Trigger',
		name: 'billionVerifyTrigger',
		icon: {
			light: 'file:../../icons/billionverify.svg',
			dark: 'file:../../icons/billionverify.dark.svg',
		},
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["events"].join(", ")}}',
		description: 'Starts the workflow when a BillionVerify file verification job or domain search finishes',
		defaults: {
			name: 'BillionVerify Trigger',
		},
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: CREDENTIAL_NAME,
				required: true,
			},
		],
		webhooks: [
			{
				name: 'default',
				httpMethod: 'POST',
				responseMode: 'onReceived',
				path: 'webhook',
			},
		],
		properties: [
			{
				displayName:
					'BillionVerify only delivers webhooks to HTTPS URLs, so this n8n instance must be reachable over HTTPS. Every delivery is checked against the signing secret before the workflow starts.',
				name: 'httpsNotice',
				type: 'notice',
				default: '',
			},
			{
				displayName: 'Events',
				name: 'events',
				type: 'multiOptions',
				required: true,
				options: WEBHOOK_EVENTS,
				default: ['file.completed'],
				description: 'The events that start the workflow',
			},
		],
	};

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const webhookData = this.getWorkflowStaticData('node');
				if (!webhookData.webhookId) return false;

				const webhookUrl = this.getNodeWebhookUrl('default') as string;
				const events = this.getNodeParameter('events') as string[];
				const result = await billionVerifyApiRequest.call(this, 'GET', '/v1/webhooks');
				const webhooks = Array.isArray(result.webhooks) ? (result.webhooks as IDataObject[]) : [];
				const existing = webhooks.find((webhook) => webhook.id === webhookData.webhookId);

				if (existing && existing.url === webhookUrl && sameEvents(existing.events, events)) {
					return true;
				}
				if (existing) {
					// Registered with an old URL or event list: replace it.
					await billionVerifyApiRequest.call(
						this,
						'DELETE',
						`/v1/webhooks/${pathSegment(String(existing.id))}`,
					);
				}
				delete webhookData.webhookId;
				delete webhookData.webhookSecret;
				return false;
			},

			async create(this: IHookFunctions): Promise<boolean> {
				const webhookUrl = this.getNodeWebhookUrl('default') as string;
				const events = this.getNodeParameter('events') as string[];
				if (!webhookUrl.startsWith('https://')) {
					throw new NodeOperationError(
						this.getNode(),
						`BillionVerify only delivers webhooks to HTTPS URLs, but this n8n webhook URL is ${webhookUrl}`,
						{
							description:
								'Serve n8n over HTTPS and set the N8N_WEBHOOK_URL (WEBHOOK_URL on older versions) environment variable to its public https:// address.',
						},
					);
				}
				if (events.length === 0) {
					throw new NodeOperationError(this.getNode(), 'Select at least one event');
				}

				const result = await billionVerifyApiRequest.call(this, 'POST', '/v1/webhooks', {
					body: { url: webhookUrl, events },
				});
				if (!result.id || !result.secret) {
					throw new NodeOperationError(
						this.getNode(),
						'BillionVerify did not return a webhook ID and signing secret',
					);
				}
				const webhookData = this.getWorkflowStaticData('node');
				webhookData.webhookId = result.id as string;
				webhookData.webhookSecret = result.secret as string;
				return true;
			},

			async delete(this: IHookFunctions): Promise<boolean> {
				const webhookData = this.getWorkflowStaticData('node');
				if (!webhookData.webhookId) return true;
				try {
					await billionVerifyApiRequest.call(
						this,
						'DELETE',
						`/v1/webhooks/${pathSegment(String(webhookData.webhookId))}`,
					);
				} catch (error) {
					if ((error as NodeApiError).httpCode !== '404') {
						throw new NodeApiError(this.getNode(), error as JsonObject);
					}
					this.logger.debug('BillionVerify webhook was already deleted', {
						webhookId: webhookData.webhookId,
					});
				}
				delete webhookData.webhookId;
				delete webhookData.webhookSecret;
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const webhookData = this.getWorkflowStaticData('node');
		const secret = webhookData.webhookSecret as string | undefined;
		const headers = this.getHeaderData() as IDataObject;
		const signature = String(headers['x-webhook-signature'] ?? '');
		const timestamp = String(headers['x-webhook-timestamp'] ?? '');
		const request = this.getRequestObject() as unknown as { rawBody?: Buffer; body?: unknown };
		const rawBody = request.rawBody ?? Buffer.from(JSON.stringify(request.body ?? {}));

		const reject = (reason: string): IWebhookResponseData => {
			this.getResponseObject().status(401).json({ error: reason });
			return { noWebhookResponse: true };
		};

		if (!secret)
			return reject('No signing secret is stored for this trigger; reactivate the workflow');
		if (!signature || !timestamp)
			return reject('Missing X-Webhook-Signature or X-Webhook-Timestamp');

		const signedAt = parseTimestampSeconds(timestamp);
		const ageSeconds = Math.abs(Date.now() / 1000 - signedAt);
		if (!Number.isFinite(signedAt) || ageSeconds > MAX_TIMESTAMP_SKEW_SECONDS) {
			return reject('Webhook timestamp is missing or too old');
		}
		if (!verifyBillionVerifySignature(secret, timestamp, rawBody, signature)) {
			return reject('Invalid webhook signature');
		}

		const body = this.getBodyData() as IDataObject;
		const events = this.getNodeParameter('events') as string[];
		if (typeof body.event === 'string' && !events.includes(body.event)) {
			return { webhookResponse: { received: true } };
		}
		return { workflowData: [this.helpers.returnJsonArray(body)] };
	}
}
