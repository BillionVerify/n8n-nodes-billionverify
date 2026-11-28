import type {
	IBinaryData,
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	IN8nHttpFullResponse,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';

export const CREDENTIAL_NAME = 'billionVerifyApi';

type BillionVerifyContext = IExecuteFunctions | IHookFunctions;

interface RequestOptions {
	body?: IDataObject | Buffer;
	qs?: IDataObject;
	headers?: IDataObject;
	/** Request timeout in milliseconds. */
	timeout?: number;
	itemIndex?: number;
}

/** Encodes a user-supplied ID before it is placed in a URL path segment. */
export function pathSegment(value: string): string {
	return encodeURIComponent(value.trim());
}

async function baseUrl(this: BillionVerifyContext): Promise<string> {
	const credentials = await this.getCredentials(CREDENTIAL_NAME);
	const url = (credentials.baseUrl as string | undefined) || 'https://api.billionverify.com';
	return url.replace(/\/+$/, '');
}

/**
 * The API wraps every JSON response in `{ success, code, message, data }`.
 * A `success: false` body is turned into a NodeApiError; otherwise `data` is returned.
 */
function unwrapEnvelope(this: BillionVerifyContext, response: unknown, itemIndex?: number) {
	if (response === null || typeof response !== 'object' || Array.isArray(response)) {
		return response as IDataObject;
	}
	const envelope = response as IDataObject;
	if (envelope.success === false) {
		throw new NodeApiError(this.getNode(), envelope as JsonObject, {
			message: apiErrorMessage(envelope) ?? 'The BillionVerify API returned an error',
			itemIndex,
		});
	}
	return (envelope.data ?? envelope) as IDataObject;
}

function apiErrorMessage(body: IDataObject): string | undefined {
	const detail = body.error as IDataObject | undefined;
	const parts = [body.message, detail?.message].filter(
		(part): part is string => typeof part === 'string' && part.length > 0,
	);
	const unique = [...new Set(parts)];
	return unique.length ? unique.join(': ') : undefined;
}

function errorBody(error: unknown): IDataObject | undefined {
	type HttpLike = { response?: { body?: unknown; data?: unknown } };
	const candidate = error as HttpLike & { cause?: HttpLike };
	const raw =
		candidate?.response?.body ??
		candidate?.response?.data ??
		candidate?.cause?.response?.body ??
		candidate?.cause?.response?.data;
	if (raw && typeof raw === 'object' && !Buffer.isBuffer(raw) && !(raw instanceof ArrayBuffer)) {
		return raw as IDataObject;
	}
	if (typeof raw === 'string' || Buffer.isBuffer(raw) || raw instanceof ArrayBuffer) {
		try {
			return JSON.parse(Buffer.from(raw as string).toString('utf8')) as IDataObject;
		} catch {
			return undefined;
		}
	}
	return undefined;
}

/**
 * Turns any request failure into a NodeApiError whose message is the API's own
 * error text (for example "Insufficient credits"), so users see why it failed.
 */
function toNodeApiError(this: BillionVerifyContext, error: unknown, itemIndex?: number) {
	const body = errorBody(error);
	const message = body ? apiErrorMessage(body) : undefined;
	if (error instanceof NodeApiError) {
		if (message) error.message = message;
		if (itemIndex !== undefined) error.context.itemIndex = itemIndex;
		return error;
	}
	return new NodeApiError(this.getNode(), error as JsonObject, {
		itemIndex,
		...(message ? { message } : {}),
	});
}

/** Sends a JSON request to the BillionVerify API and returns the unwrapped `data` object. */
export async function billionVerifyApiRequest(
	this: BillionVerifyContext,
	method: IHttpRequestMethods,
	path: string,
	options: RequestOptions = {},
): Promise<IDataObject> {
	const requestOptions: IHttpRequestOptions = {
		method,
		url: `${await baseUrl.call(this)}${path}`,
		qs: options.qs,
		headers: { Accept: 'application/json', ...options.headers },
		json: !Buffer.isBuffer(options.body),
		timeout: options.timeout,
	};
	if (options.body !== undefined) requestOptions.body = options.body;

	let response: unknown;
	try {
		response = await this.helpers.httpRequestWithAuthentication.call(
			this,
			CREDENTIAL_NAME,
			requestOptions,
		);
	} catch (error) {
		throw toNodeApiError.call(this, error, options.itemIndex);
	}
	return unwrapEnvelope.call(this, response, options.itemIndex);
}

/** Downloads a file (for example a results CSV) and returns it as n8n binary data. */
export async function billionVerifyApiDownload(
	this: IExecuteFunctions,
	path: string,
	fallbackFileName: string,
	options: RequestOptions = {},
): Promise<IBinaryData> {
	let response: IN8nHttpFullResponse;
	try {
		response = (await this.helpers.httpRequestWithAuthentication.call(this, CREDENTIAL_NAME, {
			method: 'GET',
			url: `${await baseUrl.call(this)}${path}`,
			qs: options.qs,
			encoding: 'arraybuffer',
			returnFullResponse: true,
			timeout: options.timeout,
		})) as IN8nHttpFullResponse;
	} catch (error) {
		throw toNodeApiError.call(this, error, options.itemIndex);
	}

	const buffer = Buffer.from(response.body as ArrayBuffer);
	const contentType = String(response.headers['content-type'] ?? 'text/csv').split(';')[0];
	if (contentType === 'application/json') {
		// Error envelopes can come back with a 2xx status; surface them as errors.
		let parsed: unknown;
		try {
			parsed = JSON.parse(buffer.toString('utf8'));
		} catch {
			parsed = undefined;
		}
		if (parsed !== undefined) unwrapEnvelope.call(this, parsed, options.itemIndex);
	}

	const disposition = String(response.headers['content-disposition'] ?? '');
	const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition);
	const fileName = match ? decodeURIComponent(match[1]) : fallbackFileName;
	return await this.helpers.prepareBinaryData(buffer, fileName, contentType);
}

export interface MultipartFile {
	fieldName: string;
	fileName: string;
	mimeType: string;
	data: Buffer;
}

/** Builds a multipart/form-data body without any runtime dependency. */
export function buildMultipartBody(
	fields: Record<string, string>,
	file: MultipartFile,
): { body: Buffer; contentType: string } {
	const boundary = `----n8nBillionVerify${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
	const escape = (value: string) => value.replace(/["\r\n]/g, '_');
	const chunks: Buffer[] = [];
	for (const [name, value] of Object.entries(fields)) {
		chunks.push(
			Buffer.from(
				`--${boundary}\r\nContent-Disposition: form-data; name="${escape(name)}"\r\n\r\n${value}\r\n`,
			),
		);
	}
	chunks.push(
		Buffer.from(
			`--${boundary}\r\nContent-Disposition: form-data; name="${escape(file.fieldName)}"; filename="${escape(file.fileName)}"\r\nContent-Type: ${file.mimeType}\r\n\r\n`,
		),
	);
	chunks.push(file.data);
	chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`));
	return { body: Buffer.concat(chunks), contentType: `multipart/form-data; boundary=${boundary}` };
}

/** Uploads an input item's binary file as multipart/form-data. */
export async function billionVerifyApiUpload(
	this: IExecuteFunctions,
	path: string,
	itemIndex: number,
	binaryPropertyName: string,
	fields: Record<string, string>,
): Promise<IDataObject> {
	const binaryData = this.helpers.assertBinaryData(itemIndex, binaryPropertyName);
	const data = await this.helpers.getBinaryDataBuffer(itemIndex, binaryPropertyName);
	const { body, contentType } = buildMultipartBody(fields, {
		fieldName: 'file',
		fileName: binaryData.fileName ?? 'upload.csv',
		mimeType: binaryData.mimeType || 'application/octet-stream',
		data,
	});
	return await billionVerifyApiRequest.call(this, 'POST', path, {
		body,
		headers: { 'Content-Type': contentType },
		itemIndex,
	});
}
