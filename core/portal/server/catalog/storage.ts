import type { FieldSpec, IntegrationDef } from './types.ts';

const BUNNY_REGIONS = [
  { value: 'storage.bunnycdn.com', label: 'Falkenstein, DE (storage.bunnycdn.com)' },
  { value: 'uk.storage.bunnycdn.com', label: 'London, UK' },
  { value: 'se.storage.bunnycdn.com', label: 'Stockholm, SE' },
  { value: 'ny.storage.bunnycdn.com', label: 'New York, US' },
  { value: 'la.storage.bunnycdn.com', label: 'Los Angeles, US' },
  { value: 'sg.storage.bunnycdn.com', label: 'Singapore, SG' },
  { value: 'syd.storage.bunnycdn.com', label: 'Sydney, AU' },
  { value: 'br.storage.bunnycdn.com', label: 'São Paulo, BR' },
  { value: 'jh.storage.bunnycdn.com', label: 'Johannesburg, ZA' },
];

/** Every storage test can also upload a tiny text file and return its public address. Never stored. */
const UPLOAD_TEST: FieldSpec[] = [
  { key: 'upload', label: 'Also upload a small test file', type: 'boolean', help: 'Uploads dashapp-portal-test/connection-test.txt (a few bytes) and shows its public URL.' },
];

/** File and image storage. Apps upload through their server; public URLs and keys are safe in client bundles. */
export const STORAGE_INTEGRATIONS: IntegrationDef[] = [
  {
    id: 'bunny-storage', name: 'Bunny Storage', slot: 'storage', scopes: ['global', 'app'], envScoped: true,
    description: 'Edge storage zones served through a Bunny CDN pull zone.',
    docsUrl: 'https://docs.bunny.net/reference/storage-api', brand: { color: '#FF7F00', monogram: 'BN' },
    fields: [
      { key: 'storageZone', label: 'Storage zone name', type: 'text', required: true, pattern: '^[a-z0-9][a-z0-9-]{2,63}$', patternMessage: 'Use the zone name: lowercase letters, digits and dashes', placeholder: 'myapp-staging', help: 'Storage → your zone.', envVar: 'BUNNY_STORAGE_ZONE' },
      { key: 'accessKey', label: 'Storage zone password', type: 'secret', required: true, pattern: '^[A-Za-z0-9-]{30,}$', help: 'Storage zone → FTP & API access → Password (not the account API key).', envVar: 'BUNNY_STORAGE_ACCESS_KEY' },
      { key: 'hostname', label: 'Primary region', type: 'select', required: true, defaultValue: 'storage.bunnycdn.com', options: BUNNY_REGIONS, help: 'The region the zone was created in; it decides the API host name.', envVar: 'BUNNY_STORAGE_HOSTNAME' },
      { key: 'cdnUrl', label: 'Pull zone URL', type: 'url', placeholder: 'https://myapp.b-cdn.net', help: 'Public address that serves the zone’s files.', envVar: 'BUNNY_CDN_URL', public: true },
    ],
    testInputs: UPLOAD_TEST,
  },
  {
    id: 'imagekit', name: 'ImageKit', slot: 'storage', scopes: ['global', 'app'], envScoped: true,
    description: 'Image and video storage with real-time transformations and a CDN.',
    docsUrl: 'https://imagekit.io/docs/api-keys', brand: { color: '#0450D5', monogram: 'IK' },
    fields: [
      { key: 'publicKey', label: 'Public key', type: 'text', required: true, pattern: '^public_[A-Za-z0-9+/=]{10,}$', patternMessage: 'Public keys start with public_', help: 'Developer options → API keys.', envVar: 'IMAGEKIT_PUBLIC_KEY', public: true },
      { key: 'privateKey', label: 'Private key', type: 'secret', required: true, pattern: '^private_[A-Za-z0-9+/=]{10,}$', patternMessage: 'Private keys start with private_', help: 'Developer options → API keys. Server only.', envVar: 'IMAGEKIT_PRIVATE_KEY' },
      { key: 'urlEndpoint', label: 'URL endpoint', type: 'url', required: true, placeholder: 'https://ik.imagekit.io/your_id', help: 'Developer options → URL endpoint.', envVar: 'IMAGEKIT_URL_ENDPOINT', public: true },
    ],
    testInputs: UPLOAD_TEST,
  },
  {
    id: 'cloudinary', name: 'Cloudinary', slot: 'storage', scopes: ['global', 'app'], envScoped: true,
    description: 'Image and video storage, transformations and delivery.',
    docsUrl: 'https://cloudinary.com/documentation/admin_api#ping_cloudinary_servers', brand: { color: '#3448C5', monogram: 'CL' },
    fields: [
      { key: 'cloudName', label: 'Cloud name', type: 'text', required: true, pattern: '^[A-Za-z0-9_-]{1,64}$', help: 'Console → Settings → Product environment.', envVar: 'CLOUDINARY_CLOUD_NAME', public: true },
      { key: 'apiKey', label: 'API key', type: 'text', required: true, pattern: String.raw`^\d{10,20}$`, help: 'Settings → API Keys.', envVar: 'CLOUDINARY_API_KEY' },
      { key: 'apiSecret', label: 'API secret', type: 'secret', required: true, pattern: '^[A-Za-z0-9_-]{20,40}$', help: 'Settings → API Keys. Server only.', envVar: 'CLOUDINARY_API_SECRET' },
      { key: 'uploadPreset', label: 'Unsigned upload preset', type: 'text', pattern: '^[A-Za-z0-9_-]{1,64}$', help: 'Optional, for uploads straight from the browser or app.', envVar: 'CLOUDINARY_UPLOAD_PRESET', public: true },
    ],
    testInputs: UPLOAD_TEST,
  },
  {
    id: 's3', name: 'S3-compatible storage', slot: 'storage', scopes: ['global', 'app'], envScoped: true,
    description: 'AWS S3, Cloudflare R2, DigitalOcean Spaces, Backblaze B2, Wasabi or any S3-compatible bucket.',
    docsUrl: 'https://docs.aws.amazon.com/AmazonS3/latest/API/API_ListObjectsV2.html', brand: { color: '#569A31', monogram: 'S3' },
    fields: [
      { key: 'endpoint', label: 'Endpoint', type: 'url', placeholder: 'https://<account id>.r2.cloudflarestorage.com', help: 'Blank for AWS S3. R2: https://<account id>.r2.cloudflarestorage.com; Spaces: https://<region>.digitaloceanspaces.com; B2: https://s3.<region>.backblazeb2.com; Wasabi: https://s3.<region>.wasabisys.com.', envVar: 'S3_ENDPOINT' },
      { key: 'region', label: 'Region', type: 'text', required: true, defaultValue: 'us-east-1', pattern: '^[a-z0-9-]{2,32}$', help: 'For example us-east-1, or auto for Cloudflare R2.', envVar: 'S3_REGION' },
      { key: 'bucket', label: 'Bucket', type: 'text', required: true, pattern: String.raw`^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$`, help: 'One bucket per environment.', envVar: 'S3_BUCKET' },
      { key: 'accessKeyId', label: 'Access key ID', type: 'text', required: true, pattern: '^[A-Za-z0-9]{16,128}$', help: 'A key limited to this bucket.', envVar: 'S3_ACCESS_KEY_ID' },
      { key: 'secretAccessKey', label: 'Secret access key', type: 'secret', required: true, pattern: String.raw`^\S{20,}$`, help: 'Shown once when the key is created.', envVar: 'S3_SECRET_ACCESS_KEY' },
      { key: 'pathStyle', label: 'Path-style addresses', type: 'boolean', defaultValue: 'false', help: 'Turn on for MinIO and other servers that need <endpoint>/<bucket> addresses.', envVar: 'S3_FORCE_PATH_STYLE' },
      { key: 'publicUrl', label: 'Public URL', type: 'url', placeholder: 'https://files.example.com', help: 'Public or CDN address of the bucket, for links to uploaded files.', envVar: 'S3_PUBLIC_URL', public: true },
    ],
    testInputs: UPLOAD_TEST,
  },
];
