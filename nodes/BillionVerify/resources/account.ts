import type { IExecuteFunctions, INodeExecutionData, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import { billionVerifyApiRequest } from '../shared/transport';

export const accountDescription: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['account'] } },
		options: [
			{
				name: 'Get Credits',
				value: 'getCredits',
				action: 'Get the credit balance',
				description: 'Get the current credit balance and usage of the account. Free.',
			},
		],
		default: 'getCredits',
	},
];

export async function executeAccount(
	this: IExecuteFunctions,
	operation: string,
	i: number,
): Promise<INodeExecutionData[]> {
	if (operation === 'getCredits') {
		const result = await billionVerifyApiRequest.call(this, 'GET', '/v1/credits', {
			itemIndex: i,
		});
		return [{ json: result, pairedItem: { item: i } }];
	}
	throw new NodeOperationError(this.getNode(), `Unsupported account operation: ${operation}`, {
		itemIndex: i,
	});
}
