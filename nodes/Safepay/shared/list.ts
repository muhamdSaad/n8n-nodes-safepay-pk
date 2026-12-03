import type { IDataObject } from 'n8n-workflow';
import { FULL_RESPONSE } from './constants';
import { type SafepayContext, errorsOf, isAuthFailure } from './context';

// Safepay requires both values, so use the defaults when none are set
export function pageQuery(ctx: SafepayContext, maxLimit = Infinity): IDataObject {
	const options = ctx.param<IDataObject>('listOptions', {});
	return {
		limit: Math.min(Number(options.limit) || 50, maxLimit),
		page: Number(options.page) || 1,
	};
}

// Safepay reports list errors either as status.errors or as a plain message
const listError = (response: IDataObject): string | null =>
	errorsOf(response) ?? (typeof response.message === 'string' ? response.message : null);

// Fetches a list and returns one output item per entry
export async function listItems(
	ctx: SafepayContext,
	path: string,
	qs: IDataObject,
): Promise<void> {
	const full = await ctx.request('GET', path, undefined, { ...FULL_RESPONSE, qs });
	const statusCode = full.statusCode as number;
	const response = (
		typeof full.body === 'object' && full.body !== null ? full.body : {}
	) as IDataObject;

	if (statusCode >= 300) {
		const safepayError = listError(response);

		if (isAuthFailure(statusCode)) throw ctx.apiError(response, statusCode, safepayError);

		ctx.push({
			success: false,
			statusCode,
			message: 'Safepay rejected the request',
			safepayError,
			environment: ctx.environment,
		});
		return;
	}

	const data = response?.data ?? response;
	// The list may be returned directly or inside a field of the data
	const list = Array.isArray(data)
		? data
		: typeof data === 'object' && data !== null
			? Object.values(data as IDataObject).find(Array.isArray)
			: undefined;

	if (!Array.isArray(list)) {
		ctx.output(response);
		return;
	}

	for (const entry of list as IDataObject[]) {
		// Safepay includes the merchant's secret key in each payment, so leave it out
		const item: IDataObject = { ...entry };
		if (typeof item.client === 'object' && item.client !== null) {
			const client = { ...(item.client as IDataObject) };
			delete client.api_key;
			item.client = client;
		}
		ctx.push({ ...item, environment: ctx.environment });
	}
}
