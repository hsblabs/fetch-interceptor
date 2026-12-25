export type XhrRequestMetadata = Readonly<{
	method: string;
	url: string;
	headers: readonly (readonly [name: string, value: string])[];
}>;

type XhrResponseSource = Pick<
	XMLHttpRequest,
	| "getAllResponseHeaders"
	| "response"
	| "responseType"
	| "responseText"
	| "status"
	| "statusText"
>;

const nullBodyStatusCodes: readonly number[] = [204, 205, 304];

function serializeDocument<T>(body: T): Exclude<T, Document> | string {
	return typeof Document !== "undefined" && body instanceof Document
		? new XMLSerializer().serializeToString(body)
		: (body as Exclude<T, Document>);
}

export function createXhrRequest(
	{ headers, method, url }: XhrRequestMetadata,
	body?: Document | XMLHttpRequestBodyInit | null,
	withCredentials = false,
): Request {
	return new Request(url, {
		body:
			body == null || /^(get|head)$/i.test(method)
				? null
				: serializeDocument(body),
		credentials: withCredentials ? "include" : "same-origin",
		headers: headers as [string, string][],
		method,
	});
}

export function parseXhrResponseHeaders(rawHeaders: string): Headers {
	const headers = new Headers();

	for (const line of rawHeaders.split(/[\r\n]+/)) {
		const separatorIndex = line.indexOf(":");
		const name = line.slice(0, Math.max(separatorIndex, 0)).trim();

		if (name) {
			headers.append(name, line.slice(separatorIndex + 1).trim());
		}
	}

	return headers;
}

function toResponseBody(xhr: XhrResponseSource): BodyInit | null {
	const { response } = xhr;

	if (response == null) {
		try {
			return xhr.responseText;
		} catch {
			return null;
		}
	}

	return xhr.responseType === "json"
		? JSON.stringify(response)
		: serializeDocument(response);
}

export function createXhrResponse(xhr: XhrResponseSource): Response {
	const { status, statusText } = xhr;

	if (status === 0) {
		// Response.error() is the only standard Response representation with status 0.
		return Response.error();
	}

	return new Response(
		nullBodyStatusCodes.includes(status) ? null : toResponseBody(xhr),
		{
			status,
			statusText,
			headers: parseXhrResponseHeaders(xhr.getAllResponseHeaders()),
		},
	);
}
