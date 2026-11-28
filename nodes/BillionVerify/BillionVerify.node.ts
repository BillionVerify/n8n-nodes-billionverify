import type {
	IExecuteFunctions,
	JsonObject,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { accountDescription, executeAccount } from './resources/account';
import { emailDescription, executeEmail } from './resources/email';
import { emailFinderDescription, executeEmailFinder } from './resources/emailFinder';
import { executeFile, fileDescription } from './resources/file';
import { executeWebhook, webhookDescription } from './resources/webhook';
import { CREDENTIAL_NAME } from './shared/transport';

// Programmatic style: file uploads need multipart binary bodies, results come back
// as CSV binaries, and Verify Bulk fans one API response out into one item per email.
export class BillionVerify implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'BillionVerify',
		name: 'billionVerify',
		icon: {
			light: 'file:../../icons/billionverify.svg',
			dark: 'file:../../icons/billionverify.dark.svg',
		},
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Verify email addresses, clean lists, and find emails on company domains',
		defaults: {
			name: 'BillionVerify',
		},
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: CREDENTIAL_NAME,
				required: true,
			},
		],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Account', value: 'account' },
					{ name: 'Email', value: 'email' },
					{ name: 'Email Finder', value: 'emailFinder' },
					{ name: 'File', value: 'file' },
					{ name: 'Webhook', value: 'webhook' },
				],
				default: 'email',
			},
			...emailDescription,
			...fileDescription,
			...accountDescription,
			...webhookDescription,
			...emailFinderDescription,
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;
				let output: INodeExecutionData[];
				if (resource === 'email') output = await executeEmail.call(this, operation, i);
				else if (resource === 'file') output = await executeFile.call(this, operation, i);
				else if (resource === 'account') output = await executeAccount.call(this, operation, i);
				else if (resource === 'webhook') output = await executeWebhook.call(this, operation, i);
				else if (resource === 'emailFinder')
					output = await executeEmailFinder.call(this, operation, i);
				else
					throw new NodeOperationError(this.getNode(), `Unsupported resource: ${resource}`, {
						itemIndex: i,
					});
				returnData.push(...output);
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({
						json: { error: (error as Error).message },
						pairedItem: { item: i },
					});
					continue;
				}
				// Both constructors hand back an error that is already of their type.
				if (error instanceof NodeApiError) {
					throw new NodeApiError(this.getNode(), error as unknown as JsonObject, { itemIndex: i });
				}
				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}

		return [returnData];
	}
}
