import { createHash, createHmac } from 'node:crypto';
import type { TestOutcome } from './connectors.ts';
import { fetchService } from './http.ts';
import { base, basic, errorOf, fail, field, getJson, ok, TEST_FILE, type Config } from './probe.ts';

/** Connection tests for file storage: list one item, and on request upload a tiny text file and return its URL. */

const TEST_PATH = `${TEST_FILE.folder}/${TEST_FILE.name}`;
const wantsUpload = (inputs: Config) => inputs.upload === 'true';

export async function testBunnyStorage(config: Config, inputs: Config): Promise<TestOutcome> {
  const root = `https://${config.hostname || 'storage.bunnycdn.com'}/${encodeURIComponent(config.storageZone ?? '')}`;
  const headers = { AccessKey: config.accessKey ?? '', accept: 'application/json' };
  const { status, body, list } = await getJson('Bunny Storage', `${root}/`, { headers });
  if (status === 401) fail('Bunny Storage', 'the storage zone password (AccessKey) was rejected');
  if (status === 404) fail('Bunny Storage', `no storage zone named ${config.storageZone ?? ''} in this region`);
  if (status >= 400) fail('Bunny Storage', errorOf(body, status));
  const found = `Storage zone ${config.storageZone ?? ''} reached (${String(list.length)} item${list.length === 1 ? '' : 's'} at the top level)`;
  if (!wantsUpload(inputs)) return ok(`${found}.`);
  const response = await fetchService('Bunny Storage', `${root}/${TEST_PATH}`, { method: 'PUT', headers: { AccessKey: config.accessKey ?? '', 'content-type': 'application/octet-stream' }, body: TEST_FILE.body });
  if (response.status >= 400) fail('Bunny Storage', `upload failed (HTTP ${String(response.status)})`);
  const url = config.cdnUrl ? `${base(config.cdnUrl)}/${TEST_PATH}` : '';
  return ok(`${found}. Uploaded ${TEST_PATH}${url ? `: ${url}` : '. Add the pull zone URL to get a public link.'}`);
}

export async function testImagekit(config: Config, inputs: Config): Promise<TestOutcome> {
  const auth = basic(config.privateKey ?? '', '');
  const { status, body } = await getJson('ImageKit', 'https://api.imagekit.io/v1/files?limit=1', { headers: { authorization: auth } });
  if (status === 401 || status === 403) fail('ImageKit', `the private key was rejected (${errorOf(body, status)})`);
  if (status >= 400) fail('ImageKit', errorOf(body, status));
  if (!wantsUpload(inputs)) return ok('Private key accepted; the media library can be read.');
  const form = new FormData();
  form.append('file', new Blob([TEST_FILE.body], { type: 'text/plain' }), TEST_FILE.name);
  form.append('fileName', TEST_FILE.name);
  form.append('folder', `/${TEST_FILE.folder}`);
  form.append('useUniqueFileName', 'false');
  const upload = await getJson('ImageKit', 'https://upload.imagekit.io/api/v1/files/upload', { method: 'POST', headers: { authorization: auth }, body: form });
  if (upload.status >= 400) fail('ImageKit', `upload failed: ${errorOf(upload.body, upload.status)}`);
  return ok(`Private key accepted. Uploaded ${TEST_PATH}: ${field(upload.body, 'url')}`);
}

/** Cloudinary signs upload parameters with SHA-1 over the sorted parameters followed by the API secret. */
export function cloudinarySignature(params: Record<string, string>, secret: string): string {
  const payload = Object.keys(params).sort().map((key) => `${key}=${params[key] ?? ''}`).join('&');
  return createHash('sha1').update(payload + secret).digest('hex');
}

export async function testCloudinary(config: Config, inputs: Config): Promise<TestOutcome> {
  const cloud = encodeURIComponent(config.cloudName ?? '');
  const { status, body } = await getJson('Cloudinary', `https://api.cloudinary.com/v1_1/${cloud}/ping`, { headers: { authorization: basic(config.apiKey ?? '', config.apiSecret ?? '') } });
  if (status === 401) fail('Cloudinary', `the API key or secret was rejected (${errorOf(body, status)})`);
  if (status === 404) fail('Cloudinary', `no cloud named ${config.cloudName ?? ''}`);
  if (status >= 400) fail('Cloudinary', errorOf(body, status));
  if (!wantsUpload(inputs)) return ok(`Cloud ${config.cloudName ?? ''} answered the Admin API ping.`);
  const params = { overwrite: 'true', public_id: TEST_PATH, timestamp: String(Math.floor(Date.now() / 1000)) };
  const form = new FormData();
  form.append('file', new Blob([TEST_FILE.body], { type: 'text/plain' }), TEST_FILE.name);
  for (const [key, value] of Object.entries(params)) form.append(key, value);
  form.append('api_key', config.apiKey ?? '');
  form.append('signature', cloudinarySignature(params, config.apiSecret ?? ''));
  const upload = await getJson('Cloudinary', `https://api.cloudinary.com/v1_1/${cloud}/raw/upload`, { method: 'POST', body: form });
  if (upload.status >= 400) fail('Cloudinary', `upload failed: ${errorOf(upload.body, upload.status)}`);
  return ok(`Cloud ${config.cloudName ?? ''} answered. Uploaded ${TEST_PATH}: ${field(upload.body, 'secure_url')}`);
}

const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
const hmac = (key: string | Buffer, data: string) => createHmac('sha256', key).update(data).digest();
/** RFC 3986 encoding as AWS expects it (encodeURIComponent leaves !'()* alone). */
const awsEncode = (value: string) => encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

export type SignInput = {
  method: string; url: URL; region: string; accessKeyId: string; secretAccessKey: string; payloadHash: string; date: Date;
  service?: string; headers?: Record<string, string>;
};

/** AWS Signature Version 4 (header auth) for S3 and S3-compatible APIs. Returns the headers to send. */
export function signV4(input: SignInput): Record<string, string> {
  const amzDate = input.date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const day = amzDate.slice(0, 8);
  const service = input.service ?? 's3';
  const headers: Record<string, string> = { ...input.headers, host: input.url.host, 'x-amz-content-sha256': input.payloadHash, 'x-amz-date': amzDate };
  const names = Object.keys(headers).map((name) => name.toLowerCase()).sort();
  const lower = Object.fromEntries(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value.trim().replace(/\s+/g, ' ')]));
  const query = [...input.url.searchParams.entries()].map(([key, value]) => [awsEncode(key), awsEncode(value)] as const)
    .sort(([a, x], [b, y]) => (a === b ? (x < y ? -1 : 1) : a < b ? -1 : 1)).map(([key, value]) => `${key}=${value}`).join('&');
  const path = input.url.pathname.split('/').map((segment) => awsEncode(decodeURIComponent(segment))).join('/') || '/';
  const canonical = [input.method, path, query, names.map((name) => `${name}:${lower[name] ?? ''}\n`).join(''), names.join(';'), input.payloadHash].join('\n');
  const scope = `${day}/${input.region}/${service}/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonical)].join('\n');
  const key = hmac(hmac(hmac(hmac(`AWS4${input.secretAccessKey}`, day), input.region), service), 'aws4_request');
  const signature = createHmac('sha256', key).update(toSign).digest('hex');
  return { ...headers, authorization: `AWS4-HMAC-SHA256 Credential=${input.accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}` };
}

/** Address of the bucket: virtual-hosted (bucket.host) by default, or endpoint/bucket for path-style servers. */
export function bucketUrl(config: Config): URL {
  const bucket = config.bucket ?? '';
  const endpoint = config.endpoint ? new URL(config.endpoint) : new URL(`https://s3.${config.region || 'us-east-1'}.amazonaws.com`);
  if (config.pathStyle === 'true') return new URL(`${base(endpoint.origin)}/${bucket}/`);
  return new URL(`${endpoint.protocol}//${bucket}.${endpoint.host}/`);
}

const xml = (body: string, tag: string) => new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(body)?.[1] ?? '';

export async function testS3(config: Config, inputs: Config): Promise<TestOutcome> {
  const credentials = { region: config.region || 'us-east-1', accessKeyId: config.accessKeyId ?? '', secretAccessKey: config.secretAccessKey ?? '' };
  const list = bucketUrl(config);
  list.searchParams.set('list-type', '2');
  list.searchParams.set('max-keys', '1');
  const empty = sha256('');
  const response = await fetchService('S3', list.toString(), { headers: signV4({ ...credentials, method: 'GET', url: list, payloadHash: empty, date: new Date() }) });
  const body = await response.text();
  if (response.status >= 300) {
    const code = xml(body, 'Code');
    const hints: Record<string, string> = {
      InvalidAccessKeyId: 'the access key ID is unknown', SignatureDoesNotMatch: 'the secret access key is wrong', AccessDenied: 'the key may not list this bucket',
      NoSuchBucket: `no bucket named ${config.bucket ?? ''}`, PermanentRedirect: 'the bucket is in another region', AuthorizationHeaderMalformed: 'the region is wrong',
    };
    fail('S3', hints[code] ?? (xml(body, 'Message') || `HTTP ${String(response.status)}`));
  }
  const found = `Bucket ${config.bucket ?? ''} listed (${xml(body, 'KeyCount') || '0'} object in the first page)`;
  if (!wantsUpload(inputs)) return ok(`${found}.`);
  const object = new URL(`${base(bucketUrl(config).toString())}/${TEST_PATH}`);
  const headers = signV4({ ...credentials, method: 'PUT', url: object, payloadHash: sha256(TEST_FILE.body), date: new Date(), headers: { 'content-type': 'text/plain' } });
  const put = await fetchService('S3', object.toString(), { method: 'PUT', headers, body: TEST_FILE.body });
  if (put.status >= 300) fail('S3', `upload failed: ${xml(await put.text(), 'Code') || `HTTP ${String(put.status)}`}`);
  const url = config.publicUrl ? `${base(config.publicUrl)}/${TEST_PATH}` : object.toString();
  return ok(`${found}. Uploaded ${TEST_PATH}: ${url}`);
}
