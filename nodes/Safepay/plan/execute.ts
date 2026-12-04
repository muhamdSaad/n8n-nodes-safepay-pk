import type { IDataObject } from 'n8n-workflow';
import { FULL_RESPONSE } from '../shared/constants';
import { type SafepayContext, errorsOf, isAuthFailure } from '../shared/context';
import { listItems, pageQuery } from '../shared/list';

// Safepay reports plan errors either as status.errors or as a plain message
const planError = (reply: IDataObject): string | null =>
	errorsOf(reply) ?? (typeof reply.message === 'string' ? reply.message : null);

const UPDATE_FIELDS: Record<string, string> = {
	active: 'active',
	description: 'description',
	name: 'name',
	product: 'product',
	trialDays: 'trial_period_days',
};

// Get, Update and Delete work on one plan and share their rejection handling
async function managePlan(ctx: SafepayContext) {
	const path = `/client/plans/v1/${ctx.id('planId', 'Plan ID')}/`;
	let response: IDataObject;

	if (ctx.operation === 'getPlan') {
		response = await ctx.request('GET', path, undefined, FULL_RESPONSE);
	} else if (ctx.operation === 'updatePlan') {
		const fields = ctx.param<IDataObject>('planUpdateFields', {});
		const body: IDataObject = { plan_id: ctx.text('planId') };
		let changes = 0;
		for (const [field, apiName] of Object.entries(UPDATE_FIELDS)) {
			if (fields[field] === undefined) continue;
			body[apiName] = field === 'trialDays' ? Number(fields[field]) : fields[field];
			changes++;
		}
		if (!changes) throw ctx.error('Add at least one field to update');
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
			planId: ctx.text('planId'),
			...(ctx.operation === 'deletePlan' ? { deleted: true } : {}),
		});
		return;
	}

	const safepayError = planError(reply);

	if (isAuthFailure(statusCode)) throw ctx.apiError(reply, statusCode, safepayError);

	ctx.push({
		success: false,
		planId: ctx.text('planId'),
		statusCode,
		message:
			statusCode === 404 ? 'No plan was found with this ID' : 'Safepay rejected the request',
		safepayError,
		environment: ctx.environment,
	});
}

async function createPlan(ctx: SafepayContext) {
	const extra = ctx.param<IDataObject>('planAdditionalFields', {});
	// One time plans have no interval or billing cycles
	const isRecurring = ctx.param<string>('planType') === 'RECURRING';

	const response = await ctx.request(
		'POST',
		'/client/plans/v1/',
		{
			name: ctx.text('planName'),
			// Safepay expects the lowest denomination (paisa or cents), as text
			amount: String(Math.round(ctx.param<number>('planPrice') * 100)),
			currency: ctx.param<string>('planCurrency'),
			product: ctx.text('planProduct'),
			type: ctx.param<string>('planType'),
			...(isRecurring
				? {
						interval: ctx.param<string>('planInterval'),
						interval_count: ctx.param<number>('planIntervalCount'),
					}
				: {}),
			trial_period_days: ctx.param<number>('planTrialDays'),
			description: String(extra.description ?? ''),
			...(isRecurring && extra.billingCycles !== undefined
				? { number_of_billing_cycles: Number(extra.billingCycles) }
				: {}),
			active: ctx.param<boolean>('planActive', true),
			apply_amount_change_on_existing_subscriptions: false,
		},
		FULL_RESPONSE,
	);
	const statusCode = response.statusCode as number;
	const reply = (
		typeof response.body === 'object' && response.body !== null ? response.body : {}
	) as IDataObject;

	if (statusCode < 300) {
		ctx.output(reply, { success: true });
		return;
	}

	const safepayError = planError(reply);

	if (isAuthFailure(statusCode)) throw ctx.apiError(reply, statusCode, safepayError);

	ctx.push({
		success: false,
		statusCode,
		message: 'Safepay rejected the request',
		safepayError,
		environment: ctx.environment,
	});
}

export async function executePlan(ctx: SafepayContext): Promise<void> {
	switch (ctx.operation) {
		case 'createPlan':
			return createPlan(ctx);
		case 'getPlan':
		case 'updatePlan':
		case 'deletePlan':
			return managePlan(ctx);
		case 'getManyPlans':
			return listItems(ctx, '/client/plans/v1/search', pageQuery(ctx));
		default:
			throw ctx.error(`The operation "${ctx.operation}" is not supported for plans`);
	}
}