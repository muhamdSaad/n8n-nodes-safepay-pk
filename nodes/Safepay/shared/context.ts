import {
	NodeApiError,
	NodeOperationError,
	type IDataObject,
	type IExecuteFunctions,
	type IHttpRequestOptions,
	type INodeExecutionData,
	type JsonObject,
} from 'n8n-workflow';

export interface SafepayConfig {
	environment: string;
	apiKey: string;
	apiUrl: string;
	checkoutUrl: string;
	subscribeUrl: string;
}

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE';

// Everything a resource handler needs to process one input item
export interface SafepayContext extends SafepayConfig {
	operation: string;
	// The workflow's time zone, used to read dates that carry no offset
	timezone: string;
	request: (
		method: HttpMethod,
		path: string,
		body?: IDataObject,
		extra?: Partial<IHttpRequestOptions>,
	) => Promise<IDataObject>;
	param: <T = unknown>(name: string, fallback?: unknown) => T;
	text: (name: string) => string;
	id: (name: string, label: string) => string;
	positiveAmount: () => number;
	output: (response: IDataObject, extra?: IDataObject) => void;
	push: (json: IDataObject) => void;
	error: (message: string) => NodeOperationError;
	apiError: (
		body: IDataObject | undefined,
		statusCode: number,
		description: string | null,
	) => NodeApiError;
}

export type ResourceHandler = (ctx: SafepayContext) => Promise<void>;

export const toQuery = (parameters: string[][]) =>
	parameters.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&');

// Safepay reports most errors as status.errors
export const errorsOf = (reply: IDataObject | undefined): string | null => {
	const errors = (reply?.status as IDataObject | undefined)?.errors;
	return Array.isArray(errors) ? errors.join('; ') : null;
};

// Wrong credentials affect every request, so these stop the node
export const isAuthFailure = (statusCode: number) => statusCode === 401 || statusCode === 403;

export function createContext(
	executeFunctions: IExecuteFunctions,
	index: number,
	config: SafepayConfig,
	operation: string,
	returnData: INodeExecutionData[],
): SafepayContext {
	const param = <T = unknown>(name: string, fallback?: unknown) =>
		executeFunctions.getNodeParameter(name, index, fallback) as T;

	const text = (name: string) => String(param(name, '')).trim();

	const error = (message: string) =>
		new NodeOperationError(executeFunctions.getNode(), message, { itemIndex: index });

	return {
		...config,
		operation,
		timezone: executeFunctions.getTimezone(),
		param,
		text,
		error,

		request: async (method, path, body, extra) => {
			const options: IHttpRequestOptions = {
				method,
				url: `${config.apiUrl}${path}`,
				body,
				json: true,
				...extra,
			};
			try {
				return (await executeFunctions.helpers.httpRequestWithAuthentication.call(
					executeFunctions,
					'safepayApi',
					options,
				)) as IDataObject;
			} catch (caught) {
				throw new NodeApiError(executeFunctions.getNode(), caught as JsonObject, {
					itemIndex: index,
				});
			}
		},

		// An empty ID would point the request at a different endpoint
		id: (name, label) => {
			const value = text(name);
			if (!value) throw error(`${label} is required`);
			return encodeURIComponent(value);
		},

		positiveAmount: () => {
			const value = param<number>('amount');
			if (!(value > 0)) throw error('Amount must be greater than 0');
			return value;
		},

		// Returns the data object of a Safepay response as the output item
		output: (response, extra = {}) => {
			const data = response?.data ?? response;
			const isObject = typeof data === 'object' && data !== null && !Array.isArray(data);
			returnData.push({
				json: isObject
					? { ...extra, ...(data as IDataObject), environment: config.environment }
					: { ...extra, data, environment: config.environment },
				pairedItem: { item: index },
			});
		},

		push: (json) => {
			returnData.push({ json, pairedItem: { item: index } });
		},

		apiError: (body, statusCode, description) =>
			new NodeApiError(executeFunctions.getNode(), (body ?? {}) as JsonObject, {
				httpCode: String(statusCode),
				description: description ?? undefined,
				itemIndex: index,
			}),
	};
}
