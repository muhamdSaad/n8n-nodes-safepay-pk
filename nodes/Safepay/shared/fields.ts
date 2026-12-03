import type { INodeProperties, INodePropertyOptions } from 'n8n-workflow';

export const CURRENCIES: INodePropertyOptions[] = [
	{ name: 'British Pound Sterling (GBP)', value: 'GBP' },
	{ name: 'Canadian Dollar (CAD)', value: 'CAD' },
	{ name: 'Euro (EUR)', value: 'EUR' },
	{ name: 'Pakistani Rupee (PKR)', value: 'PKR' },
	{ name: 'Saudi Riyal (SAR)', value: 'SAR' },
	{ name: 'United Arab Emirates Dirham (AED)', value: 'AED' },
	{ name: 'United States Dollar (USD)', value: 'USD' },
];

// Success and Cancel URL, used by every checkout link operation
export const redirectFields = (operation: string): INodeProperties[] => [
	{
		displayName: 'Success URL',
		name: 'redirectUrl',
		type: 'string',
		default: 'https://example.com/success',
		required: true,
		placeholder: 'https://example.com/success',
		description: 'Where the customer goes after paying',
		displayOptions: { show: { operation: [operation] } },
	},
	{
		displayName: 'Cancel URL',
		name: 'cancelUrl',
		type: 'string',
		default: 'https://example.com/cancel',
		required: true,
		placeholder: 'https://example.com/cancel',
		description: 'Where the customer goes after cancelling',
		displayOptions: { show: { operation: [operation] } },
	},
];

// Limit and Page, used by every Get Many operation
export const listOptionsField = (operation: string): INodeProperties => ({
	displayName: 'Options',
	name: 'listOptions',
	type: 'collection',
	placeholder: 'Add Option',
	default: {},
	displayOptions: { show: { operation: [operation] } },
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
});
