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
import countries from './node_data';

const SUBSCRIPTION_ACTIONS = [
	'cancelSubscription',
	'getSubscription',
	'pauseSubscription',
	'resumeSubscription',
];

// Explains why a refund or void was rejected, based on the tracker state
const REJECTION_REASONS: Record<string, string> = {
	TRACKER_STARTED: 'The payment has not been completed yet',
	TRACKER_REFUNDED: 'The payment has already been refunded',
	TRACKER_VOIDED: 'The payment has already been voided',
};

// Read the status code in the node, so a rejection can be returned as output
const FULL_RESPONSE = { returnFullResponse: true, ignoreHttpStatusErrors: true };

// n8n leaves out an empty object body, so send "{}" as text
const EMPTY_JSON_BODY = {
	...FULL_RESPONSE,
	body: '{}',
	headers: { 'Content-Type': 'application/json' },
};

// Explains why a subscription action was rejected, based on its current status
const subscriptionRejection = (operation: string, status: string | null): string => {
	if (!status) return 'Safepay rejected the request';
	if (operation === 'resumeSubscription') {
		return `The subscription is ${status}. Only a paused subscription can be resumed`;
	}
	if (operation === 'pauseSubscription') {
		return status === 'PAUSED'
			? 'The subscription is already paused. Resume it before pausing it again'
			: `The subscription is ${status} and cannot be paused`;
	}
	return status === 'PAUSED'
		? 'A paused subscription cannot be canceled. Resume it first'
		: `The subscription is ${status}. Only trialing, incomplete or active subscriptions can be canceled`;
};

// Explains why a customer request was rejected
const customerRejection = (statusCode: number): string =>
	statusCode === 404
		? 'No customer was found with this ID'
		: 'Safepay rejected the request. The customer may not exist or may have been deleted';

const toQuery = (parameters: string[][]) =>
	parameters.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&');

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
					{ name: 'Subscription', value: 'subscription' },
				],
				default: 'payment',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['customer'] } },
				options: [
					{
						name: 'Create',
						value: 'createCustomer',
						action: 'Create a customer',
						description: 'Create a new customer',
					},
					{
						name: 'Delete',
						value: 'deleteCustomer',
						action: 'Delete a customer',
						description: 'Permanently delete a customer. This cannot be undone.',
					},
					{
						name: 'Get',
						value: 'getCustomer',
						action: 'Get a customer',
						description: 'Get the details of a customer',
					},
					{
						name: 'Get Many',
						value: 'getManyCustomers',
						action: 'Get many customers',
						description: 'List your customers',
					},
					{
						name: 'Update',
						value: 'updateCustomer',
						action: 'Update a customer',
						description: 'Change the details of a customer',
					},
				],
				default: 'createCustomer',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['payment'] } },
				options: [
					{
						name: 'Create Checkout Link',
						value: 'createCheckoutLink',
						action: 'Create a checkout link',
						description: 'Create a hosted payment page link',
					},
					{
						name: 'Get Many',
						value: 'getManyPayments',
						action: 'Get many payments',
						description: 'List your payments, for example for daily reports',
					},
					{
						name: 'Get Payment Status',
						value: 'getPaymentStatus',
						action: 'Get a payment status',
						description: 'Check whether a payment has been completed',
					},
					{
						name: 'Refund',
						value: 'refundPayment',
						action: 'Refund a payment',
						description: 'Return all or part of a payment to the customer',
					},
					{
						name: 'Void',
						value: 'voidPayment',
						action: 'Void a payment',
						description: 'Stop a recent payment from being settled',
					},
				],
				default: 'createCheckoutLink',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['subscription'] } },
				options: [
					{
						name: 'Cancel',
						value: 'cancelSubscription',
						action: 'Cancel a subscription',
						description: 'Permanently cancel a subscription',
					},
					{
						name: 'Create Checkout Link',
						value: 'createSubscriptionLink',
						action: 'Create a subscription checkout link',
						description: 'Create a link where a customer can subscribe to a plan',
					},
					{
						name: 'Get',
						value: 'getSubscription',
						action: 'Get a subscription',
						description: 'Get the details of a subscription',
					},
					{
						name: 'Pause',
						value: 'pauseSubscription',
						action: 'Pause a subscription',
						description: 'Pause payment collection for a subscription',
					},
					{
						name: 'Resume',
						value: 'resumeSubscription',
						action: 'Resume a subscription',
						description: 'Resume a paused subscription',
					},
				],
				default: 'createSubscriptionLink',
			},
			{
				displayName: 'Amount',
				name: 'amount',
				type: 'number',
				typeOptions: { minValue: 0, numberPrecision: 2 },
				default: 0,
				required: true,
				description: 'Amount in normal units, for example 1500 for Rs 1,500',
				displayOptions: { show: { operation: ['createCheckoutLink', 'refundPayment'] } },
			},
			{
				displayName: 'Currency',
				name: 'currency',
				type: 'options',
				options: [
					{ name: 'British Pound Sterling (GBP)', value: 'GBP' },
					{ name: 'Canadian Dollar (CAD)', value: 'CAD' },
					{ name: 'Euro (EUR)', value: 'EUR' },
					{ name: 'Pakistani Rupee (PKR)', value: 'PKR' },
					{ name: 'Saudi Riyal (SAR)', value: 'SAR' },
					{ name: 'United Arab Emirates Dirham (AED)', value: 'AED' },
					{ name: 'United States Dollar (USD)', value: 'USD' },
				],
				default: 'PKR',
				displayOptions: { show: { operation: ['createCheckoutLink', 'refundPayment'] } },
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
				displayName: 'Customer ID',
				name: 'checkoutCustomerId',
				type: 'string',
				default: '',
				placeholder: 'cus_...',
				description: "Pre-fills the checkout page with this saved customer's details",
				displayOptions: { show: { operation: ['createCheckoutLink'] } },
			},
			{
				displayName: 'Success URL',
				name: 'redirectUrl',
				type: 'string',
				default: 'https://example.com/success',
				required: true,
				placeholder: 'https://example.com/success',
				description: 'Where the customer goes after paying',
				displayOptions: { show: { operation: ['createCheckoutLink', 'createSubscriptionLink'] } },
			},
			{
				displayName: 'Cancel URL',
				name: 'cancelUrl',
				type: 'string',
				default: 'https://example.com/cancel',
				required: true,
				placeholder: 'https://example.com/cancel',
				description: 'Where the customer goes after cancelling',
				displayOptions: { show: { operation: ['createCheckoutLink', 'createSubscriptionLink'] } },
			},
			{
				displayName: 'Tracker',
				name: 'tracker',
				type: 'string',
				default: '',
				required: true,
				placeholder: 'track_...',
				description: 'The tracker returned by Create Checkout Link',
				displayOptions: {
					show: { operation: ['getPaymentStatus', 'refundPayment', 'voidPayment'] },
				},
			},
			{
				displayName: 'Void Type',
				name: 'voidKind',
				type: 'options',
				options: [
					{ name: 'Capture', value: 'VOID_CAPTURE', description: 'Void a separate capture' },
					{
						name: 'Payment',
						value: 'VOID_PAYMENT',
						description: 'Void a payment that was authorized and captured together',
					},
				],
				default: 'VOID_PAYMENT',
				displayOptions: { show: { operation: ['voidPayment'] } },
			},
			{
				displayName: 'Customer ID',
				name: 'customerId',
				type: 'string',
				default: '',
				required: true,
				placeholder: 'cus_...',
				displayOptions: {
					show: { operation: ['getCustomer', 'updateCustomer', 'deleteCustomer'] },
				},
			},
			{
				displayName: 'Update Fields',
				name: 'updateFields',
				type: 'collection',
				placeholder: 'Add Field',
				default: {},
				description: 'Fields you leave out stay unchanged',
				displayOptions: { show: { operation: ['updateCustomer'] } },
				options: [
					{
						displayName: 'Country',
						name: 'country',
						type: 'options',
						options: countries,
						default: 'PK',
						description: 'Two-letter country code',
					},
					{ displayName: 'Email', name: 'email', type: 'string', default: '', placeholder: 'name@email.com' },
					{ displayName: 'First Name', name: 'firstName', type: 'string', default: '' },
					{ displayName: 'Last Name', name: 'lastName', type: 'string', default: '' },
					{
						displayName: 'Phone Number',
						name: 'phoneNumber',
						type: 'string',
						default: '',
						placeholder: '+<country code><number>',
						description: 'Include the country code, with no spaces, for example +14155550123',
					},
				],
			},
			{
				displayName: 'Options',
				name: 'listOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: { show: { operation: ['getManyCustomers', 'getManyPayments'] } },
				options: [
					{
						displayName: 'Limit',
						name: 'limit',
						type: 'number',
						typeOptions: { minValue: 1 },
						default: 50,
						description: 'Max number of results to return',
					},
					{
						displayName: 'Page',
						name: 'page',
						type: 'number',
						typeOptions: { minValue: 1 },
						default: 1,
						description: 'Which page to return',
					},
				],
			},
			{
				displayName: 'Filters',
				name: 'paymentFilters',
				type: 'collection',
				placeholder: 'Add Filter',
				default: {},
				displayOptions: { show: { operation: ['getManyPayments'] } },
				options: [
					{
						displayName: 'End Date',
						name: 'endDate',
						type: 'dateTime',
						default: '',
						description: 'Only payments up to this date and time',
					},
					{
						displayName: 'Maximum Amount',
						name: 'maxAmount',
						type: 'number',
						typeOptions: { minValue: 0, numberPrecision: 2 },
						default: 0,
						description: 'Only payments up to this amount, in normal units, for example 5000 for Rs 5,000',
					},
					{
						displayName: 'Minimum Amount',
						name: 'minAmount',
						type: 'number',
						typeOptions: { minValue: 0, numberPrecision: 2 },
						default: 0,
						description: 'Only payments from this amount, in normal units, for example 2000 for Rs 2,000',
					},
					{
						displayName: 'Sort Order',
						name: 'direction',
						type: 'options',
						options: [
							{ name: 'Newest First', value: 'DESC' },
							{ name: 'Oldest First', value: 'ASC' },
						],
						default: 'DESC',
					},
					{
						displayName: 'Start Date',
						name: 'startDate',
						type: 'dateTime',
						default: '',
						description: 'Only payments from this date and time',
					},
					{
						displayName: 'States',
						name: 'states',
						type: 'multiOptions',
						options: [
							{ name: 'Authorized', value: 'TRACKER_AUTHORIZED', description: 'Authorized but not yet captured' },
							{ name: 'Cancelled', value: 'TRACKER_CANCELLED' },
							{ name: 'Disputed', value: 'TRACKER_DISPUTED' },
							{ name: 'Enrolled', value: 'TRACKER_ENROLLED' },
							{ name: 'Failed Authentication', value: 'TRACKER_FAILED_AUTH' },
							{ name: 'Paid', value: 'TRACKER_ENDED', description: 'Payment completed' },
							{ name: 'Partially Refunded', value: 'TRACKER_PARTIAL_REFUND' },
							{ name: 'Refunded', value: 'TRACKER_REFUNDED' },
							{ name: 'Reversed', value: 'TRACKER_REVERSED' },
							{ name: 'Started', value: 'TRACKER_STARTED', description: 'Checkout opened but not paid' },
							{ name: 'Voided', value: 'TRACKER_VOIDED' },
						],
						default: [],
						description: 'Only payments in these states. Leave empty for all states.',
					},
				],
			},
			{
				displayName: 'First Name',
				name: 'firstName',
				type: 'string',
				default: '',
				required: true,
				displayOptions: { show: { operation: ['createCustomer'] } },
			},
			{
				displayName: 'Last Name',
				name: 'lastName',
				type: 'string',
				default: '',
				required: true,
				displayOptions: { show: { operation: ['createCustomer'] } },
			},
			{
				displayName: 'Email',
				name: 'email',
				type: 'string',
				default: '',
				required: true,
				placeholder: 'name@email.com',
				displayOptions: { show: { operation: ['createCustomer'] } },
			},
			{
				displayName: 'Phone Number',
				name: 'phoneNumber',
				type: 'string',
				default: '',
				required: true,
				placeholder: '+<country code><number>',
				description: 'Include the country code, with no spaces, for example +14155550123',
				displayOptions: { show: { operation: ['createCustomer'] } },
			},
			{
				displayName: 'Country',
				name: 'country',
				type: 'options',
				options: countries,
				default: 'PK',
				description: 'Two-letter country code',
				displayOptions: { show: { operation: ['createCustomer'] } },
			},
			{
				displayName: 'Plan ID',
				name: 'planId',
				type: 'string',
				default: '',
				required: true,
				placeholder: 'plan_...',
				description: 'The ID of a plan created in Safepay',
				displayOptions: { show: { operation: ['createSubscriptionLink'] } },
			},
			{
				displayName: 'Reference',
				name: 'reference',
				type: 'string',
				default: '',
				description: 'Your own ID for matching this subscription later',
				displayOptions: { show: { operation: ['createSubscriptionLink'] } },
			},
			{
				displayName: 'Subscription ID',
				name: 'subscriptionId',
				type: 'string',
				default: '',
				required: true,
				placeholder: 'sub_...',
				displayOptions: { show: { operation: SUBSCRIPTION_ACTIONS } },
			},
			{
				displayName: 'Pause Behavior',
				name: 'pauseBehavior',
				type: 'options',
				options: [
					{ name: 'Keep as Ready', value: 'KEEP_AS_READY' },
					{ name: 'Mark Uncollectible', value: 'MARK_UNCOLLECTIBLE' },
					{ name: 'Mark Void', value: 'MARK_VOID' },
				],
				default: 'KEEP_AS_READY',
				description: 'How Safepay treats payments while the subscription is paused',
				displayOptions: { show: { operation: ['pauseSubscription'] } },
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
		const subscribeUrl = isProduction
			? 'https://getsafepay.com/checkout/subscribe'
			: 'https://sandbox.api.getsafepay.com/checkout/subscribe';

		for (let i = 0; i < items.length; i++) {
			try {
				const operation = this.getNodeParameter('operation', i) as string;

				const request = async (
					method: 'GET' | 'POST' | 'PUT' | 'DELETE',
					path: string,
					body?: IDataObject,
					extra?: Partial<IHttpRequestOptions>,
				) => {
					const options: IHttpRequestOptions = {
						method,
						url: `${apiUrl}${path}`,
						body,
						json: true,
						...extra,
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

				const text = (name: string) => String(this.getNodeParameter(name, i, '')).trim();

				// An empty ID would point the request at a different endpoint
				const id = (name: string, label: string) => {
					const value = text(name);
					if (!value) {
						throw new NodeOperationError(this.getNode(), `${label} is required`, { itemIndex: i });
					}
					return encodeURIComponent(value);
				};

				const positiveAmount = () => {
					const value = this.getNodeParameter('amount', i) as number;
					if (!(value > 0)) {
						throw new NodeOperationError(this.getNode(), 'Amount must be greater than 0', {
							itemIndex: i,
						});
					}
					return value;
				};

				// Returns the data object of a Safepay response as the output item
				const output = (response: IDataObject, extra: IDataObject = {}) => {
					const data = response?.data ?? response;
					const isObject = typeof data === 'object' && data !== null && !Array.isArray(data);
					returnData.push({
						json: isObject
							? { ...extra, ...(data as IDataObject), environment }
							: { ...extra, data, environment },
						pairedItem: { item: i },
					});
				};

				if (operation === 'createCustomer') {
					output(
						await request('POST', '/user/customers/v1/', {
							first_name: text('firstName'),
							last_name: text('lastName'),
							email: text('email'),
							phone_number: text('phoneNumber'),
							country: text('country').toUpperCase(),
							is_guest: false,
						}),
					);
					continue;
				}

				if (operation === 'getManyCustomers' || operation === 'getManyPayments') {
					const options = this.getNodeParameter('listOptions', i, {}) as IDataObject;
					// Safepay requires both values, so use the defaults when none are set
					// Safepay allows at most 30 payments per page
					const maxLimit = operation === 'getManyPayments' ? 30 : Infinity;
					const qs: IDataObject = {
						limit: Math.min(Number(options.limit) || 50, maxLimit),
						page: Number(options.page) || 1,
					};

					if (operation === 'getManyPayments') {
						const filters = this.getNodeParameter('paymentFilters', i, {}) as IDataObject;
						((filters.states as string[] | undefined) ?? []).forEach((state, index) => {
							qs[`states[${index}]`] = state;
						});
						if (filters.direction) qs.direction = String(filters.direction);
						// Safepay expects the lowest denomination (paisa or cents)
						for (const [field, name] of [['minAmount', 'amount_lower'], ['maxAmount', 'amount_upper']]) {
							const value = Number(filters[field]);
							if (filters[field] !== undefined && value > 0) qs[name] = Math.round(value * 100);
						}

						// Safepay expects dates as Unix time in seconds
						for (const [field, label, name] of [
							['startDate', 'Start Date', 'start_at'],
							['endDate', 'End Date', 'end_at'],
						]) {
							const value = String(filters[field] ?? '').trim();
							if (!value) continue;
							const time = new Date(value).getTime();
							if (Number.isNaN(time)) {
								throw new NodeOperationError(this.getNode(), `${label} is not a valid date`, {
									itemIndex: i,
								});
							}
							qs[name] = Math.floor(time / 1000);
						}
					}

					const path =
						operation === 'getManyCustomers' ? '/user/customers/v1/' : '/reporter/api/v2/payments';
					const full = await request('GET', path, undefined, { ...FULL_RESPONSE, qs });
					const statusCode = full.statusCode as number;
					const response = (
						typeof full.body === 'object' && full.body !== null ? full.body : {}
					) as IDataObject;

					if (statusCode >= 300) {
						const errors = (response.status as IDataObject | undefined)?.errors;
						// Safepay reports list errors either as status.errors or as a plain message
						const safepayError = Array.isArray(errors)
							? errors.join('; ')
							: typeof response.message === 'string'
								? response.message
								: null;

						// Wrong credentials affect every request, so stop the node
						if (statusCode === 401 || statusCode === 403) {
							throw new NodeApiError(this.getNode(), response as JsonObject, {
								httpCode: String(statusCode),
								description: safepayError ?? undefined,
								itemIndex: i,
							});
						}

						returnData.push({
							json: {
								success: false,
								statusCode,
								message: 'Safepay rejected the request',
								safepayError,
								environment,
							},
							pairedItem: { item: i },
						});
						continue;
					}

					const data = response?.data ?? response;
					// The list may be returned directly or inside a field of the data
					const list = Array.isArray(data)
						? data
						: typeof data === 'object' && data !== null
							? Object.values(data as IDataObject).find(Array.isArray)
							: undefined;

					if (Array.isArray(list)) {
						for (const entry of list as IDataObject[]) {
							// Safepay includes the merchant's secret key in each payment, so leave it out
							const item: IDataObject = { ...entry };
							if (typeof item.client === 'object' && item.client !== null) {
								const client = { ...(item.client as IDataObject) };
								delete client.api_key;
								item.client = client;
							}
							returnData.push({
								json: { ...item, environment },
								pairedItem: { item: i },
							});
						}
					} else {
						output(response);
					}
					continue;
				}

				if (
					operation === 'getCustomer' ||
					operation === 'updateCustomer' ||
					operation === 'deleteCustomer'
				) {
					const customerId = id('customerId', 'Customer ID');
					const path = `/user/customers/v1/${customerId}`;
					let response: IDataObject;

					if (operation === 'getCustomer') {
						response = await request('GET', path, undefined, FULL_RESPONSE);
					} else if (operation === 'updateCustomer') {
						const fields = this.getNodeParameter('updateFields', i, {}) as IDataObject;
						const names: Record<string, string> = {
							firstName: 'first_name',
							lastName: 'last_name',
							email: 'email',
							phoneNumber: 'phone_number',
							country: 'country',
						};
						const body: IDataObject = {};
						for (const [field, apiName] of Object.entries(names)) {
							const value = String(fields[field] ?? '').trim();
							if (value) body[apiName] = field === 'country' ? value.toUpperCase() : value;
						}
						if (!Object.keys(body).length) {
							throw new NodeOperationError(
								this.getNode(),
								'Add at least one field to update',
								{ itemIndex: i },
							);
						}
						response = await request('PUT', path, body, FULL_RESPONSE);
					} else {
						response = await request('DELETE', path, undefined, FULL_RESPONSE);
					}

					const statusCode = response.statusCode as number;
					const reply = (
						typeof response.body === 'object' && response.body !== null ? response.body : {}
					) as IDataObject;

					if (statusCode < 300) {
						output(reply, {
							success: true,
							customerId: text('customerId'),
							...(operation === 'deleteCustomer' ? { deleted: true } : {}),
						});
						continue;
					}

					const errors = (reply.status as IDataObject | undefined)?.errors;
					const safepayError = Array.isArray(errors) ? errors.join('; ') : null;

					// Wrong credentials affect every request, so stop the node
					if (statusCode === 401 || statusCode === 403) {
						throw new NodeApiError(this.getNode(), reply as JsonObject, {
							httpCode: String(statusCode),
							description: safepayError ?? undefined,
							itemIndex: i,
						});
					}

					returnData.push({
						json: {
							success: false,
							customerId: text('customerId'),
							statusCode,
							message:
								customerRejection(statusCode),
							safepayError,
							environment,
						},
						pairedItem: { item: i },
					});
					continue;
				}

				if (SUBSCRIPTION_ACTIONS.includes(operation)) {
					const path = `/client/subscriptions/v1/${id('subscriptionId', 'Subscription ID')}`;

					if (operation === 'getSubscription') {
						output(await request('GET', path));
						continue;
					}

					const send =
						operation === 'cancelSubscription'
							? request('POST', `${path}/cancel`, undefined, EMPTY_JSON_BODY)
							: operation === 'resumeSubscription'
								? request('PUT', `${path}/resumption`, undefined, EMPTY_JSON_BODY)
								: request(
									'PUT',
									path,
									{
										pause_collection: {
											payment_collection_behavior: this.getNodeParameter(
												'pauseBehavior',
												i,
											) as string,
										},
									},
									FULL_RESPONSE,
								);
					const response = await send;
					const statusCode = response.statusCode as number;
					const reply = (
						typeof response.body === 'object' && response.body !== null ? response.body : {}
					) as IDataObject;

					if (statusCode < 300) {
						output(reply, { success: true });
						continue;
					}

					const errors = (reply.status as IDataObject | undefined)?.errors;
					const safepayError = Array.isArray(errors) ? errors.join('; ') : null;

					// Wrong credentials affect every request, so stop the node
					if (statusCode === 401 || statusCode === 403) {
						throw new NodeApiError(this.getNode(), reply as JsonObject, {
							httpCode: String(statusCode),
							description: safepayError ?? undefined,
							itemIndex: i,
						});
					}

					let status: string | null = null;
					try {
						const current = await request('GET', path);
						const found = current.data as IDataObject | undefined;
						status =
							(((found?.subscription ?? found) as IDataObject | undefined)?.status as
								| string
								| undefined) ?? null;
					} catch {
						// The rejection is still worth returning if the status lookup fails
					}

					returnData.push({
						json: {
							success: false,
							subscriptionId: text('subscriptionId'),
							status,
							statusCode,
							message: subscriptionRejection(operation, status),
							safepayError,
							environment,
						},
						pairedItem: { item: i },
					});
					continue;
				}

				if (operation === 'createSubscriptionLink') {
					const planId = text('planId');
					const reference = text('reference');
					const redirectUrl = text('redirectUrl');
					const cancelUrl = text('cancelUrl');

					const passport = await request('POST', '/client/passport/v1/token');
					const tbt = passport.data as string | undefined;
					if (!planId || !tbt) {
						throw new NodeOperationError(
							this.getNode(),
							'A Plan ID and a Safepay authentication token are required',
							{ itemIndex: i },
						);
					}

					const parameters = [
						['env', environment],
						['plan_id', planId],
						['auth_token', tbt],
						['cancel_url', cancelUrl],
						['redirect_url', redirectUrl],
					];
					if (reference) parameters.push(['reference', reference]);

					returnData.push({
						json: {
							checkoutUrl: `${subscribeUrl}?${toQuery(parameters)}`,
							planId,
							reference: reference || null,
							environment,
						},
						pairedItem: { item: i },
					});
					continue;
				}

				if (operation === 'refundPayment' || operation === 'voidPayment') {
					const trackerId = id('tracker', 'Tracker');
					let body: IDataObject;

					if (operation === 'refundPayment') {
						body = {
							currency: this.getNodeParameter('currency', i) as string,
							// Safepay expects the lowest denomination (paisa or cents)
							amount: Math.round(positiveAmount() * 100),
						};
					} else {
						body = { kind: this.getNodeParameter('voidKind', i) as string };
					}

					const action = operation === 'refundPayment' ? 'refund' : 'void';
					// Read the status code here, so a rejection can be returned as output
					const response = await request('POST', `/order/payments/v3/${trackerId}/${action}`, body, {
						returnFullResponse: true,
						ignoreHttpStatusErrors: true,
					});
					const statusCode = response.statusCode as number;
					const reply = response.body as IDataObject | undefined;
					const errors = (reply?.status as IDataObject | undefined)?.errors;
					const safepayError = Array.isArray(errors) ? errors.join('; ') : null;

					if (statusCode === 400) {
						let state: unknown = null;
						try {
							const current = await request('GET', `/reporter/api/v1/payments/${trackerId}`);
							const found = current.data as IDataObject | undefined;
							state = ((found?.tracker ?? found) as IDataObject | undefined)?.state ?? null;
						} catch {
							// The rejection is still worth returning if the status lookup fails
						}

						returnData.push({
							json: {
								success: false,
								tracker: text('tracker'),
								state: state as string | null,
								message: REJECTION_REASONS[state as string] ?? 'Safepay rejected the request',
								safepayError,
								environment,
							},
							pairedItem: { item: i },
						});
						continue;
					}

					if (statusCode >= 300) {
						const details = typeof reply === 'object' && reply !== null ? reply : {};
						throw new NodeApiError(this.getNode(), details as JsonObject, {
							httpCode: String(statusCode),
							description: safepayError ?? undefined,
							itemIndex: i,
						});
					}

					const data = reply?.data as IDataObject | undefined;
					const details = (data?.tracker ?? data) as IDataObject | undefined;

					returnData.push({
						json: {
							success: true,
							tracker: text('tracker'),
							state: details?.state ?? null,
							...(operation === 'refundPayment'
								? {
									refundAmount: this.getNodeParameter('amount', i) as number,
									currency: body.currency,
								}
								: {}),
							environment,
						},
						pairedItem: { item: i },
					});
					continue;
				}

				if (operation === 'getPaymentStatus') {
					const trackerId = id('tracker', 'Tracker');
					const response = await request('GET', `/reporter/api/v1/payments/${trackerId}`);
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
							tracker: text('tracker'),
							// Converted back from the lowest denomination
							amount: typeof quote?.amount === 'number' ? quote.amount / 100 : null,
							currency: quote?.currency ?? null,
							environment,
						},
						pairedItem: { item: i },
					});
					continue;
				}

				const amount = positiveAmount();
				const currency = this.getNodeParameter('currency', i) as string;
				const orderId = text('orderId');
				const redirectUrl = text('redirectUrl');
				const cancelUrl = text('cancelUrl');
				// Optional: pre-fills the checkout page with a saved customer
				const customerId = text('checkoutCustomerId');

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
				const parameters = [
					['environment', environment],
					['tracker', tracker],
					['tbt', tbt],
					['source', 'hosted'],
					['redirect_url', redirectUrl],
					['cancel_url', cancelUrl],
				];
				if (customerId) parameters.push(['user_id', customerId]);

				returnData.push({
					json: {
						checkoutUrl: `${checkoutUrl}?${toQuery(parameters)}`,
						tracker,
						orderId,
						customerId: customerId || null,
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