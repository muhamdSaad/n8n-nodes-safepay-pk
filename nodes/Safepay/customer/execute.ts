import type { IDataObject } from 'n8n-workflow';
import { FULL_RESPONSE } from '../shared/constants';
import { type SafepayContext, errorsOf, isAuthFailure } from '../shared/context';
import { listItems, pageQuery } from '../shared/list';

// Explains why a customer request was rejected
const customerRejection = (statusCode: number): string =>
	statusCode === 404
		? 'No customer was found with this ID'
		: 'Safepay rejected the request. The customer may not exist or may have been deleted';

const UPDATE_FIELDS: Record<string, string> = {
	firstName: 'first_name',
	lastName: 'last_name',
	email: 'email',
	phoneNumber: 'phone_number',
	country: 'country',
};

async function createCustomer(ctx: SafepayContext) {
	ctx.output(
		await ctx.request('POST', '/user/customers/v1/', {
			first_name: ctx.text('firstName'),
			last_name: ctx.text('lastName'),
			email: ctx.text('email'),
			phone_number: ctx.text('phoneNumber'),
			country: ctx.text('country').toUpperCase(),
			is_guest: false,
		}),
	);
}

// Get, Update and Delete work on one customer and share their rejection handling
async function manageCustomer(ctx: SafepayContext) {
	const path = `/user/customers/v1/${ctx.id('customerId', 'Customer ID')}`;
	let response: IDataObject;

	if (ctx.operation === 'getCustomer') {
		response = await ctx.request('GET', path, undefined, FULL_RESPONSE);
	} else if (ctx.operation === 'updateCustomer') {
		const fields = ctx.param<IDataObject>('updateFields', {});
		const body: IDataObject = {};
		for (const [field, apiName] of Object.entries(UPDATE_FIELDS)) {
			const value = String(fields[field] ?? '').trim();
			if (value) body[apiName] = field === 'country' ? value.toUpperCase() : value;
		}
		if (!Object.keys(body).length) throw ctx.error('Add at least one field to update');
		response = await ctx.request('PUT', path, body, FULL_RESPONSE);
	} else {
		response = await ctx.request('DELETE', path, undefined, FULL_RESPONSE);
	}

	const statusCode = response.statusCode as number;
	const reply = (
		typeof response.body === 'object' && response.body !== null ? response.body : {}
	) as IDataObject;

	if (statusCode < 300) {
		ctx.output(reply, {
			success: true,
			customerId: ctx.text('customerId'),
			...(ctx.operation === 'deleteCustomer' ? { deleted: true } : {}),
		});
		return;
	}

	const safepayError = errorsOf(reply);

	if (isAuthFailure(statusCode)) throw ctx.apiError(reply, statusCode, safepayError);

	ctx.push({
		success: false,
		customerId: ctx.text('customerId'),
		statusCode,
		message: customerRejection(statusCode),
		safepayError,
		environment: ctx.environment,
	});
}

export async function executeCustomer(ctx: SafepayContext): Promise<void> {
	switch (ctx.operation) {
		case 'createCustomer':
			return createCustomer(ctx);
		case 'getManyCustomers':
			return listItems(ctx, '/user/customers/v1/', pageQuery(ctx));
		case 'getCustomer':
		case 'updateCustomer':
		case 'deleteCustomer':
			return manageCustomer(ctx);
		default:
			throw ctx.error(`The operation "${ctx.operation}" is not supported for customers`);
	}
}
