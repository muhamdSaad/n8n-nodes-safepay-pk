// Read the status code in the node, so a rejection can be returned as output
export const FULL_RESPONSE = { returnFullResponse: true, ignoreHttpStatusErrors: true };

// n8n leaves out an empty object body, so send "{}" as text
export const EMPTY_JSON_BODY = {
	...FULL_RESPONSE,
	body: '{}',
	headers: { 'Content-Type': 'application/json' },
};
