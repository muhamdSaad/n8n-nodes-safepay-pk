import type { INodeProperties } from 'n8n-workflow';
import { listOptionsField, redirectFields } from '../shared/fields';

export const SUBSCRIPTION_ACTIONS = [
	'cancelSubscription',
	'getSubscription',
	'pauseSubscription',
	'resumeSubscription',
];

export const subscriptionDescription: INodeProperties[] = [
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
				name: 'Get Many',
				value: 'getManySubscriptions',
				action: 'Get many subscriptions',
				description: 'List your subscriptions',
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
	...redirectFields('createSubscriptionLink'),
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
	listOptionsField('getManySubscriptions'),
	{
		displayName: 'Filters',
		name: 'subscriptionFilters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: { show: { operation: ['getManySubscriptions'] } },
		options: [
			{
				displayName: 'Statuses',
				name: 'statuses',
				type: 'multiOptions',
				options: [
					{ name: 'Active', value: 'ACTIVE' },
					{ name: 'Cancelled', value: 'CANCELED' },
					{ name: 'Ended', value: 'ENDED' },
					{ name: 'Incomplete', value: 'INCOMPLETE' },
					{ name: 'Incomplete Expired', value: 'INCOMPLETE_EXPIRED' },
					{ name: 'Past Due', value: 'PAST_DUE' },
					{ name: 'Paused', value: 'PAUSED' },
					{ name: 'Trialing', value: 'TRIALING' },
					{ name: 'Unpaid', value: 'UNPAID' },
				],
				default: [],
				description: 'Only subscriptions with these statuses. Leave empty for all.',
			},
		],
	},
];
