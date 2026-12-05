import type { IDataObject } from 'n8n-workflow';
import { FULL_RESPONSE } from '../shared/constants';
import { toUnixSeconds } from '../shared/dates';
import { type SafepayContext, errorsOf, toQuery } from '../shared/context';
import { listItems, pageQuery } from '../shared/list';

// Safepay allows at most 30 payments per page
const MAX_PAYMENTS_PER_PAGE = 30;

// Explains why a refund or void was rejected, based on the tracker state
const REJECTION_REASONS: Record<string, string> = {
	TRACKER_STARTED: 'The payment has not been completed yet',
	TRACKER_REFUNDED: 'The payment has already been refunded',
	TRACKER_VOIDED: 'The payment has already been voided',
};

async function createCheckoutLink(ctx: SafepayContext) {
	const amount = ctx.positiveAmount();
	const currency = ctx.param<string>('currency');
	const orderId = ctx.text('orderId');
	const redirectUrl = ctx.text('redirectUrl');
	const cancelUrl = ctx.text('cancelUrl');
	// Optional: pre-fills the checkout page with a saved customer
	const customerId = ctx.text('checkoutCustomerId');

	// 1. Create the payment session (tracker)
	const session = await ctx.request('POST', '/order/payments/v3/', {
		merchant_api_key: ctx.apiKey,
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
	const passport = await ctx.request('POST', '/client/passport/v1/token');
	const tbt = passport.data as string | undefined;

	if (!tracker || !tbt) {
		throw ctx.error('Safepay did not return a tracker and authentication token');
	}

	// 3. Build the hosted checkout URL
	const parameters = [
		['environment', ctx.environment],
		['tracker', tracker],
		['tbt', tbt],
		['source', 'hosted'],
		['redirect_url', redirectUrl],
		['cancel_url', cancelUrl],
	];
	if (customerId) parameters.push(['user_id', customerId]);

	ctx.push({
		checkoutUrl: `${ctx.checkoutUrl}?${toQuery(parameters)}`,
		tracker,
		orderId,
		customerId: customerId || null,
		amount,
		currency,
		environment: ctx.environment,
	});
}

async function getManyPayments(ctx: SafepayContext) {
	const qs = pageQuery(ctx, MAX_PAYMENTS_PER_PAGE);
	const filters = ctx.param<IDataObject>('paymentFilters', {});

	((filters.states as string[] | undefined) ?? []).forEach((state, index) => {
		qs[`states[${index}]`] = state;
	});
	((filters.modes as string[] | undefined) ?? []).forEach((mode, index) => {
		qs[`modes[${index}]`] = mode;
	});
	if (filters.direction) qs.direction = String(filters.direction);

	const bin = String(filters.bin ?? '').trim();
	if (bin) qs.bin = bin;

	const lastFour = String(filters.lastFour ?? '').trim();
	if (lastFour) qs.last_four = lastFour;

	const customerEmail = String(filters.customerEmail ?? '').trim();
	if (customerEmail) qs.customer_email = customerEmail;

	// Safepay stores the order ID as payment metadata
	const orderId = String(filters.orderId ?? '').trim();
	if (orderId) {
		qs['meta_keys[0]'] = 'order_id';
		qs['meta_values[0]'] = orderId;
	}

	// Safepay expects the lowest denomination (paisa or cents)
	for (const [field, name] of [
		['minAmount', 'amount_lower'],
		['maxAmount', 'amount_upper'],
	]) {
		const value = Number(filters[field]);
		if (filters[field] !== undefined && value > 0) qs[name] = Math.round(value * 100);
	}

	// Safepay expects dates as Unix time in seconds
	const timeZone = String(filters.timezone || ctx.timezone);
	for (const [field, label, name] of [
		['startDate', 'Start Date', 'start_at'],
		['endDate', 'End Date', 'end_at'],
	]) {
		const value = String(filters[field] ?? '').trim();
		if (!value) continue;
		const seconds = toUnixSeconds(value, timeZone);
		if (Number.isNaN(seconds)) throw ctx.error(`${label} is not a valid date`);
		qs[name] = seconds;
	}

	await listItems(ctx, '/reporter/api/v2/payments', qs);
}

async function getPaymentStatus(ctx: SafepayContext) {
	const trackerId = ctx.id('tracker', 'Tracker');
	const response = await ctx.request('GET', `/reporter/api/v1/payments/${trackerId}`);
	const data = response.data as IDataObject | undefined;
	const details = (data?.tracker ?? data) as IDataObject | undefined;

	if (!details?.state) throw ctx.error('Safepay did not return a payment state');

	const totals = details.purchase_totals as IDataObject | undefined;
	const quote = totals?.quote_amount as IDataObject | undefined;

	ctx.push({
		paid: details.state === 'TRACKER_ENDED',
		state: details.state,
		tracker: ctx.text('tracker'),
		// Converted back from the lowest denomination
		amount: typeof quote?.amount === 'number' ? quote.amount / 100 : null,
		currency: quote?.currency ?? null,
		environment: ctx.environment,
	});
}

async function refundOrVoid(ctx: SafepayContext) {
	const isRefund = ctx.operation === 'refundPayment';
	const trackerId = ctx.id('tracker', 'Tracker');

	const body: IDataObject = isRefund
		? {
				currency: ctx.param<string>('currency'),
				// Safepay expects the lowest denomination (paisa or cents)
				amount: Math.round(ctx.positiveAmount() * 100),
			}
		: { kind: ctx.param<string>('voidKind') };

	// Read the status code here, so a rejection can be returned as output
	const response = await ctx.request(
		'POST',
		`/order/payments/v3/${trackerId}/${isRefund ? 'refund' : 'void'}`,
		body,
		FULL_RESPONSE,
	);
	const statusCode = response.statusCode as number;
	const reply = response.body as IDataObject | undefined;
	const safepayError = errorsOf(reply);

	if (statusCode === 400) {
		let state: unknown = null;
		try {
			const current = await ctx.request('GET', `/reporter/api/v1/payments/${trackerId}`);
			const found = current.data as IDataObject | undefined;
			state = ((found?.tracker ?? found) as IDataObject | undefined)?.state ?? null;
		} catch {
			// The rejection is still worth returning if the status lookup fails
		}

		ctx.push({
			success: false,
			tracker: ctx.text('tracker'),
			state: state as string | null,
			message: REJECTION_REASONS[state as string] ?? 'Safepay rejected the request',
			safepayError,
			environment: ctx.environment,
		});
		return;
	}

	if (statusCode >= 300) {
		throw ctx.apiError(typeof reply === 'object' ? reply : {}, statusCode, safepayError);
	}

	const data = reply?.data as IDataObject | undefined;
	const details = (data?.tracker ?? data) as IDataObject | undefined;

	ctx.push({
		success: true,
		tracker: ctx.text('tracker'),
		state: details?.state ?? null,
		...(isRefund ? { refundAmount: ctx.param<number>('amount'), currency: body.currency } : {}),
		environment: ctx.environment,
	});
}

export async function executePayment(ctx: SafepayContext): Promise<void> {
	switch (ctx.operation) {
		case 'createCheckoutLink':
			return createCheckoutLink(ctx);
		case 'getManyPayments':
			return getManyPayments(ctx);
		case 'getPaymentStatus':
			return getPaymentStatus(ctx);
		case 'refundPayment':
		case 'voidPayment':
			return refundOrVoid(ctx);
		default:
			throw ctx.error(`The operation "${ctx.operation}" is not supported for payments`);
	}
}
