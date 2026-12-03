import {
	NodeApiError,
	NodeConnectionTypes,
	NodeOperationError,
	type IExecuteFunctions,
	type INodeExecutionData,
	type INodeType,
	type INodeTypeDescription,
	type JsonObject,
} from 'n8n-workflow';
import { customerDescription } from './customer/description';
import { executeCustomer } from './customer/execute';
import { paymentDescription } from './payment/description';
import { executePayment } from './payment/execute';
import { planDescription } from './plan/description';
import { executePlan } from './plan/execute';
import { type ResourceHandler, type SafepayConfig, createContext } from './shared/context';
import { subscriptionDescription } from './subscription/description';
import { executeSubscription } from './subscription/execute';

const HANDLERS: Record<string, ResourceHandler> = {
	customer: executeCustomer,
	payment: executePayment,
	plan: executePlan,
	subscription: executeSubscription,
};

export class Safepay implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Safepay',
		name: 'safepay',
		icon: { light: 'file:safepay.svg', dark: 'file:safepay.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"]}}',
		description: 'Accept and manage payments in Pakistan with Safepay',
		defaults: {
			name: 'Safepay',
		},
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'safepayApi', required: true }],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Customer', value: 'customer' },
					{ name: 'Payment', value: 'payment' },
					{ name: 'Plan', value: 'plan' },
					{ name: 'Subscription', value: 'subscription' },
				],
				default: 'payment',
			},
			...customerDescription,
			...paymentDescription,
			...planDescription,
			...subscriptionDescription,
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		const credentials = await this.getCredentials('safepayApi');
		const environment = credentials.environment as string;
		const isProduction = environment === 'production';
		const config: SafepayConfig = {
			environment,
			apiKey: credentials.apiKey as string,
			apiUrl: isProduction ? 'https://api.getsafepay.com' : 'https://sandbox.api.getsafepay.com',
			checkoutUrl: isProduction
				? 'https://getsafepay.com/embedded/'
				: 'https://sandbox.api.getsafepay.com/embedded/',
			subscribeUrl: isProduction
				? 'https://getsafepay.com/checkout/subscribe'
				: 'https://sandbox.api.getsafepay.com/checkout/subscribe',
		};

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;

				const handler = HANDLERS[resource];
				if (!handler) {
					throw new NodeOperationError(this.getNode(), `Unknown resource "${resource}"`, {
						itemIndex: i,
					});
				}

				await handler(createContext(this, i, config, operation, returnData));
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({
						json: { error: (error as Error).message },
						pairedItem: { item: i },
					});
					continue;
				}
				throw new NodeApiError(this.getNode(), error as JsonObject, { itemIndex: i });
			}
		}

		return [returnData];
	}
}
