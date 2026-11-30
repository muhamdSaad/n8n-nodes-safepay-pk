import { createHmac, timingSafeEqual } from 'crypto';
import {
	NodeConnectionTypes,
	type IDataObject,
	type IHookFunctions,
	type INodeType,
	type INodeTypeDescription,
	type IWebhookFunctions,
	type IWebhookResponseData,
} from 'n8n-workflow';

// Safepay signs each webhook with HMAC-SHA512 using the endpoint's shared secret
function isValidSignature(rawBody: Buffer, signature: string, secret: string): boolean {
	const received = Buffer.from(signature.trim().toLowerCase());
	const matches = (content: Buffer | string) => {
		const expected = Buffer.from(createHmac('sha512', secret).update(content).digest('hex'));
		return expected.length === received.length && timingSafeEqual(expected, received);
	};

	if (matches(rawBody)) return true;

	// Safepay's official library also accepts the compact form of the same JSON
	try {
		return matches(JSON.stringify(JSON.parse(rawBody.toString('utf8'))));
	} catch {
		return false;
	}
}

export class SafepayTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Safepay Trigger',
		name: 'safepayTrigger',
		icon: {
			light: 'file:../Safepay/safepay.svg',
			dark: 'file:../Safepay/safepay.dark.svg',
		},
		group: ['trigger'],
		version: 1,
		subtitle:
			'={{$parameter["events"].length === 1 ? $parameter["events"][0] : $parameter["events"].length + " events"}}',
		description: 'Starts a workflow when Safepay sends a payment or subscription event',
		defaults: {
			name: 'Safepay Trigger',
		},
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'safepayApi', required: true }],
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
					'Add this node\'s webhook URL as an endpoint in the Safepay dashboard, then save the endpoint\'s shared secret in the credential',
				name: 'setupNotice',
				type: 'notice',
				default: '',
			},
			{
				displayName: 'Events',
				name: 'events',
				type: 'multiOptions',
				options: [
					{ name: 'Authorization Reversed', value: 'authorization.reversed' },
					{ name: 'Authorization Succeeded', value: 'authorization.succeeded' },
					{ name: 'Payment Dispute Lost', value: 'payment.dispute.lost' },
					{ name: 'Payment Dispute Won', value: 'payment.dispute.won' },
					{ name: 'Payment Disputed', value: 'payment.disputed' },
					{ name: 'Payment Failed', value: 'payment.failed' },
					{ name: 'Payment Refunded', value: 'payment.refunded' },
					{ name: 'Payment Succeeded', value: 'payment.succeeded' },
					{ name: 'Subscription Canceled', value: 'subscription.canceled' },
					{ name: 'Subscription Created', value: 'subscription.created' },
					{ name: 'Subscription Ended', value: 'subscription.ended' },
					{ name: 'Subscription Paused', value: 'subscription.paused' },
					{ name: 'Subscription Payment Failed', value: 'subscription.payment.failed' },
					{ name: 'Subscription Payment Succeeded', value: 'subscription.payment.succeeded' },
					{ name: 'Subscription Resumed', value: 'subscription.resumed' },
					{ name: 'Subscription Unpaid', value: 'subscription.unpaid' },
					{ name: 'Subscription Updated', value: 'subscription.updated' },
					{ name: 'Void Succeeded', value: 'void.succeeded' },
				],
				default: ['payment.succeeded'],
				required: true,
			},
		],
	};

	// The endpoint is added by hand in the Safepay dashboard,
	// so there is nothing to register or remove from here
	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				return true;
			},
			async create(this: IHookFunctions): Promise<boolean> {
				return true;
			},
			async delete(this: IHookFunctions): Promise<boolean> {
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const credentials = await this.getCredentials('safepayApi');
		const secret = ((credentials.webhookSecret as string | undefined) ?? '').trim();
		const signature = this.getHeaderData()['x-sfpy-signature'];

		const request = this.getRequestObject() as unknown as {
			rawBody?: Buffer;
			readRawBody?: () => Promise<void>;
		};
		if (!request.rawBody) await request.readRawBody?.();

		if (
			!secret ||
			typeof signature !== 'string' ||
			!request.rawBody ||
			!isValidSignature(request.rawBody, signature, secret)
		) {
			this.getResponseObject().status(401).send('Invalid signature');
			return { noWebhookResponse: true };
		}

		const body = this.getBodyData();
		const events = this.getNodeParameter('events') as string[];

		// Acknowledge events that were not selected, without starting the workflow
		if (!events.includes(body.type as string)) return {};

		const data = (body.data ?? {}) as IDataObject;
		const metadata = data.metadata as IDataObject | undefined;

		// Subscription events identify the subscription by data.id
		const isSubscription = (body.type as string).startsWith('subscription.');

		return {
			workflowData: [
				this.helpers.returnJsonArray({
					type: body.type,
					tracker: data.tracker ?? null,
					orderId: metadata?.order_id ?? null,
					subscriptionId: isSubscription ? (data.id ?? null) : null,
					planId: data.plan_id ?? null,
					customerEmail: data.customer_email ?? null,
					event: body,
				}),
			],
		};
	}
}