import {
	NodeConnectionTypes,
	NodeOperationError,
	type IDataObject,
	type IExecuteFunctions,
	type IHttpRequestOptions,
	type INodeExecutionData,
	type INodeType,
	type INodeTypeDescription,
	type JsonObject,
	NodeApiError,
} from 'n8n-workflow';

export class Safepay implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Safepay',
		name: 'safepay',
		icon: { light: 'file:safepay.svg', dark: 'file:safepay.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"]}}',
		description: 'Accept payments in Pakistan with Safepay',
		defaults: {
			name: 'Safepay',
		},
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'safepayApi', required: true }],
		properties: [
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'Create Checkout Link',
						value: 'createCheckoutLink',
						action: 'Create a checkout link',
						description: 'Create a hosted payment page link',
					},
					{
						name: 'Get Payment Status',
						value: 'getPaymentStatus',
						action: 'Get a payment status',
						description: 'Check whether a payment has been completed',
					},
				],
				default: 'createCheckoutLink',
			},
			{
				displayName: 'Amount',
				name: 'amount',
				type: 'number',
				typeOptions: { minValue: 0, numberPrecision: 2 },
				default: 0,
				required: true,
				description: 'Amount in normal units, for example 1500 for Rs 1,500',
				displayOptions: { show: { operation: ['createCheckoutLink'] } },
			},
			{
				displayName: 'Currency',
				name: 'currency',
				type: 'options',
				options: [
					{ name: 'PKR', value: 'PKR' },
					{ name: 'USD', value: 'USD' },
				],
				default: 'PKR',
				displayOptions: { show: { operation: ['createCheckoutLink'] } },
			},
			{
				displayName: 'Order ID',
				name: 'orderId',
				type: 'string',
				default: '',
				required: true,
				description: 'Your own order or invoice number',
				displayOptions: { show: { operation: ['createCheckoutLink'] } },
			},
			{
				displayName: 'Success URL',
				name: 'redirectUrl',
				type: 'string',
				default: '',
				required: true,
				placeholder: 'https://example.com/success',
				description: 'Where the customer goes after paying',
				displayOptions: { show: { operation: ['createCheckoutLink'] } },
			},
			{
				displayName: 'Cancel URL',
				name: 'cancelUrl',
				type: 'string',
				default: '',
				required: true,
				placeholder: 'https://example.com/cancel',
				description: 'Where the customer goes after cancelling',
				displayOptions: { show: { operation: ['createCheckoutLink'] } },
			},
			{
				displayName: 'Tracker',
				name: 'tracker',
				type: 'string',
				default: '',
				required: true,
				placeholder: 'track_...',
				description: 'The tracker returned by Create Checkout Link',
				displayOptions: { show: { operation: ['getPaymentStatus'] } },
			},
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		const credentials = await this.getCredentials('safepayApi');
		const environment = credentials.environment as string;
		const isProduction = environment === 'production';
		const apiUrl = isProduction
			? 'https://api.getsafepay.com'
			: 'https://sandbox.api.getsafepay.com';
		const checkoutUrl = isProduction
			? 'https://getsafepay.com/embedded/'
			: 'https://sandbox.api.getsafepay.com/embedded/';

		for (let i = 0; i < items.length; i++) {
			try {
				const operation = this.getNodeParameter('operation', i) as string;

				const request = async (method: 'GET' | 'POST', path: string, body?: IDataObject) => {
					const options: IHttpRequestOptions = {
						method,
						url: `${apiUrl}${path}`,
						body,
						json: true,
					};
					try {
						return (await this.helpers.httpRequestWithAuthentication.call(
							this,
							'safepayApi',
							options,
						)) as IDataObject;
					} catch (error) {
						throw new NodeApiError(this.getNode(), error as JsonObject, { itemIndex: i });
					}
				};

				if (operation === 'getPaymentStatus') {
					const trackerToken = (this.getNodeParameter('tracker', i) as string).trim();
					const response = await request(
						'GET',
						`/reporter/api/v1/payments/${encodeURIComponent(trackerToken)}`,
					);
					const data = response.data as IDataObject | undefined;
					const details = (data?.tracker ?? data) as IDataObject | undefined;

					if (!details?.state) {
						throw new NodeOperationError(this.getNode(), 'Safepay did not return a payment state', {
							itemIndex: i,
						});
					}

					const totals = details.purchase_totals as IDataObject | undefined;
					const quote = totals?.quote_amount as IDataObject | undefined;

					returnData.push({
						json: {
							paid: details.state === 'TRACKER_ENDED',
							state: details.state,
							tracker: trackerToken,
							// Converted back from the lowest denomination
							amount: typeof quote?.amount === 'number' ? quote.amount / 100 : null,
							currency: quote?.currency ?? null,
							environment,
						},
						pairedItem: { item: i },
					});
					continue;
				}

				const amount = this.getNodeParameter('amount', i) as number;
				const currency = this.getNodeParameter('currency', i) as string;
				const orderId = this.getNodeParameter('orderId', i) as string;
				const redirectUrl = this.getNodeParameter('redirectUrl', i) as string;
				const cancelUrl = this.getNodeParameter('cancelUrl', i) as string;

				if (!(amount > 0)) {
					throw new NodeOperationError(this.getNode(), 'Amount must be greater than 0', {
						itemIndex: i,
					});
				}

				// 1. Create the payment session (tracker)
				const session = await request('POST', '/order/payments/v3/', {
					merchant_api_key: credentials.apiKey as string,
					intent: 'CYBERSOURCE',
					mode: 'payment',
					currency,
					// Safepay expects the lowest denomination (paisa or cents)
					amount: Math.round(amount * 100),
					metadata: { order_id: orderId },
				});
				const tracker = (
					(session.data as IDataObject | undefined)?.tracker as IDataObject | undefined
				)?.token as string | undefined;

				// 2. Create the short-lived authentication token
				const passport = await request('POST', '/client/passport/v1/token');
				const tbt = passport.data as string | undefined;

				if (!tracker || !tbt) {
					throw new NodeOperationError(
						this.getNode(),
						'Safepay did not return a tracker and authentication token',
						{ itemIndex: i },
					);
				}

				// 3. Build the hosted checkout URL
				const query = [
					['environment', environment],
					['tracker', tracker],
					['tbt', tbt],
					['source', 'hosted'],
					['redirect_url', redirectUrl],
					['cancel_url', cancelUrl],
				]
					.map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
					.join('&');

				returnData.push({
					json: {
						checkoutUrl: `${checkoutUrl}?${query}`,
						tracker,
						orderId,
						amount,
						currency,
						environment,
					},
					pairedItem: { item: i },
				});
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