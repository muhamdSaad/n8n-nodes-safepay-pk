import type { IDataObject } from 'n8n-workflow';
import { EMPTY_JSON_BODY, FULL_RESPONSE } from '../shared/constants';
import { type SafepayContext, errorsOf, isAuthFailure, toQuery } from '../shared/context';
import { listItems, pageQuery } from '../shared/list';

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

async function createSubscriptionLink(ctx: SafepayContext) {
	const planId = ctx.text('planId');
	const reference = ctx.text('reference');
	const redirectUrl = ctx.text('redirectUrl');
	const cancelUrl = ctx.text('cancelUrl');

	const passport = await ctx.request('POST', '/client/passport/v1/token');
	const tbt = passport.data as string | undefined;
	if (!planId || !tbt) {
		throw ctx.error('A Plan ID and a Safepay authentication token are required');
	}

	const parameters = [
		['env', ctx.environment],
		['plan_id', planId],
		['auth_token', tbt],
		['cancel_url', cancelUrl],
		['redirect_url', redirectUrl],
	];
	if (reference) parameters.push(['reference', reference]);

	ctx.push({
		checkoutUrl: `${ctx.subscribeUrl}?${toQuery(parameters)}`,
		planId,
		reference: reference || null,
		environment: ctx.environment,
	});
}

// Pause, Resume and Cancel change a subscription and share their rejection handling
async function changeSubscription(ctx: SafepayContext, path: string) {
	const response =
		ctx.operation === 'cancelSubscription'
			? await ctx.request('POST', `${path}/cancel`, undefined, EMPTY_JSON_BODY)
			: ctx.operation === 'resumeSubscription'
				? await ctx.request('PUT', `${path}/resumption`, undefined, EMPTY_JSON_BODY)
				: await ctx.request(
					'PUT',
					path,
					{
						pause_collection: {
							payment_collection_behavior: ctx.param<string>('pauseBehavior'),
						},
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

	const safepayError = errorsOf(reply);

	if (isAuthFailure(statusCode)) throw ctx.apiError(reply, statusCode, safepayError);

	let status: string | null = null;
	try {
		const current = await ctx.request('GET', path);
		const found = current.data as IDataObject | undefined;
		status =
			(((found?.subscription ?? found) as IDataObject | undefined)?.status as string | undefined) ??
			null;
	} catch {
		// The rejection is still worth returning if the status lookup fails
	}

	ctx.push({
		success: false,
		subscriptionId: ctx.text('subscriptionId'),
		status,
		statusCode,
		message: subscriptionRejection(ctx.operation, status),
		safepayError,
		environment: ctx.environment,
	});
}

async function getManySubscriptions(ctx: SafepayContext) {
	const qs = pageQuery(ctx);
	const filters = ctx.param<IDataObject>('subscriptionFilters', {});

	((filters.statuses as string[] | undefined) ?? []).forEach((status, index) => {
		qs[`statuses[${index}]`] = status;
	});

	const planId = String(filters.planId ?? '').trim();
	if (planId) qs['plan_ids[0]'] = planId;

	await listItems(ctx, '/client/subscriptions/v1/search', qs);
}

export async function executeSubscription(ctx: SafepayContext): Promise<void> {
	if (ctx.operation === 'createSubscriptionLink') return createSubscriptionLink(ctx);
	if (ctx.operation === 'getManySubscriptions') return getManySubscriptions(ctx);

	const path = `/client/subscriptions/v1/${ctx.id('subscriptionId', 'Subscription ID')}`;

	switch (ctx.operation) {
		case 'getSubscription':
			return ctx.output(await ctx.request('GET', path));
		case 'cancelSubscription':
		case 'pauseSubscription':
		case 'resumeSubscription':
			return changeSubscription(ctx, path);
		default:
			throw ctx.error(`The operation "${ctx.operation}" is not supported for subscriptions`);
	}
}
