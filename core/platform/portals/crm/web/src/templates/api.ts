/** Email templates and their settings (`/api/o/:org/crm/email-templates…`, `/email-settings…`) and their shapes. */
import { recordApi, request, withQuery, type FileValue, type TablePage, type TableQuery } from '@dashapp/platform-ui';

const enc = encodeURIComponent;
export const crm = (org: string) => `/api/o/${enc(org)}/crm`;
export const templatesPath = (org: string) => `${crm(org)}/email-templates`;
export const templatePath = (org: string, id: string) => `${templatesPath(org)}/${enc(id)}`;
export const settingsPath = (org: string) => `${crm(org)}/email-settings`;

/** "Lead emails" (every lead variable) or "Static / no variables". Older values (business, partner, …) are kept. */
export const LEAD = 'any';
export const STATIC = 'static';
export const AUDIENCE_LABEL: Record<string, string> = {
  any: 'Lead emails', static: 'Static / no variables', business: 'Business', individual: 'Individual', partner: 'Partner', reseller: 'Reseller',
  creator: 'Creator', community: 'Community', other: 'Other',
};
export const audienceLabel = (value: string) => AUDIENCE_LABEL[value] ?? value;

export type Variable = { key: string; description: string; sample: string };
export type TemplateFile = FileValue & { url: string };

export type TemplateRow = {
  id: string; version: number; name: string; slug: string; audience: string; subject: string; description: string; active: boolean;
  createdAt: string; updatedAt: string;
};

export type Template = TemplateRow & {
  mjml: string;
  variables: Variable[];
  images: TemplateFile[];
  attachments: TemplateFile[];
  /** The lead variables this template may use (none for a static one). */
  available: Variable[];
  createdBy: string;
  updatedBy: string;
};

export type Rendered = { html: string; errors: string[]; detectedVariables: string[] };

export type TemplateChange = Partial<{
  name: string; slug: string; audience: string; subject: string; description: string; active: boolean; mjml: string; variables: Variable[];
  attachmentIds: string[]; addAttachments: string[];
}>;

type Page = TablePage<TemplateRow> & { canManage: boolean };

export const listTemplates = (org: string, query: TableQuery, signal?: AbortSignal) =>
  request<Page>(`${templatesPath(org)}/table`, { method: 'POST', body: query, signal });
export const getTemplate = (org: string, id: string) => request<Template>(templatePath(org, id));
export const createTemplate = (org: string, values: TemplateChange) => request<Template>(templatesPath(org), { method: 'POST', body: values });
export const updateTemplate = (org: string, id: string, version: number | undefined, values: TemplateChange) =>
  request<Template>(templatePath(org, id), { method: 'PUT', body: { ...values, version } });
export const deleteTemplate = (org: string, row: Pick<TemplateRow, 'id' | 'version'>) =>
  request<null>(withQuery(recordApi(org, 'email-templates', row.id), `version=${row.version}`), { method: 'DELETE' });
export const starterMjml = (org: string) => request<{ mjml: string }>(`${templatesPath(org)}/starter`);
export const renderMjml = (org: string, mjml: string, vars: Record<string, string>, signal?: AbortSignal) =>
  request<Rendered>(`${templatesPath(org)}/preview`, { method: 'POST', body: { mjml, vars }, signal });
export const writeWithAi = (org: string, prompt: string, currentMjml: string | null, audience: string) =>
  request<{ mjml: string }>(`${templatesPath(org)}/ai`, { method: 'POST', body: { prompt, currentMjml, audience } });
export const addImage = (org: string, id: string, fileId: string) =>
  request<Template>(`${templatePath(org, id)}/images`, { method: 'POST', body: { fileId } });
export const removeImage = (org: string, id: string, fileId: string) =>
  request<Template>(`${templatePath(org, id)}/images/${enc(fileId)}`, { method: 'DELETE' });
/** A video on a template: the CRM keeps it, and every email of the template carries a link to it. */
export type TemplateVideo = { id: string; name: string; mime: string; size: number; url: string; kind: 'video' };
export const listVideos = (org: string, id: string) => request<{ videos: TemplateVideo[]; maxMb: number }>(`${templatePath(org, id)}/videos`);
export const removeVideo = (org: string, id: string, video: string) =>
  request<{ removed: string }>(`${templatePath(org, id)}/videos/${enc(video)}`, { method: 'DELETE' });

/** Base64 of a slice of a file. */
async function base64Of(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Uploads a video in chunks (a request body holds at most 256 KB), reporting progress 0–1, and answers it. */
export async function uploadVideo(org: string, id: string, file: File, onProgress?: (fraction: number) => void): Promise<TemplateVideo> {
  const base = `${templatePath(org, id)}/videos`;
  const up = await request<{ uploadId: string; chunkSize: number; chunks: number }>(base, { method: 'POST', body: { name: file.name, size: file.size } });
  for (let n = 0; n < up.chunks; n += 1) {
    const data = await base64Of(file.slice(n * up.chunkSize, (n + 1) * up.chunkSize));
    await request(`${base}/uploads/${enc(up.uploadId)}/${n}`, { method: 'PUT', body: { data } });
    onProgress?.((n + 1) / up.chunks);
  }
  return request<TemplateVideo>(`${base}/uploads/${enc(up.uploadId)}/finish`, { method: 'POST' });
}
export const sendTest = (org: string, id: string, to: string, vars: Record<string, string>) =>
  request<{ ok: boolean; message: string }>(`${templatePath(org, id)}/send-test`, { method: 'POST', body: { to, vars } });

// ---- Settings ----

export type ThemeValues = {
  primaryColor: string; accentColor: string; headingColor: string; textColor: string; mutedColor: string; backgroundColor: string; cardColor: string;
  panelColor: string; borderColor: string; darkBackgroundColor: string; darkCardColor: string; darkHeadingColor: string; darkTextColor: string;
  darkPrimaryColor: string; bodyFont: string; headingFont: string; baseFontSize: number; contentPadding: number; buttonRadius: number; panelRadius: number;
  colorMode: 'AUTO' | 'LIGHT';
};
export type AssetKind = 'logo' | 'banner' | 'image';
export type Asset = {
  id: string; version: number; kind: AssetKind; name: string; url: string; fileId: string | null; mime: string | null; size: number | null;
  width: number | null; height: number | null; isEmailLogo: boolean; createdAt: string; createdBy: string;
};
export type Font = { key: string; label: string; stack: string };
export type Range = { key: keyof ThemeValues; label: string; min: number; max: number };
export type EmailSettingsView = {
  theme: ThemeValues; defaults: ThemeValues; isDefaultTheme: boolean; assets: Asset[]; emailLogo: string | null; orgLogoUrl: string | null;
  maxAssets: number; fonts: Font[]; ranges: Range[]; canManage: boolean; updatedBy: string; updatedAt: string;
};
export type NewAsset = { kind: AssetKind; fileId?: string; url?: string; name?: string; width?: number; height?: number };
export type AiPrompt = {
  key: string; name: string; description: string; role: string; required: string[]; placeholders: string[]; content: string; defaultContent: string;
  isDefault: boolean; version: number; updatedBy: string | null; updatedAt: string | null; maxLength: number;
};

export const getSettings = (org: string) => request<EmailSettingsView>(settingsPath(org));
export const saveTheme = (org: string, theme: Partial<ThemeValues>) =>
  request<{ theme: ThemeValues }>(`${settingsPath(org)}/theme`, { method: 'PUT', body: theme });
export const resetTheme = (org: string) => request<{ theme: ThemeValues }>(`${settingsPath(org)}/theme/reset`, { method: 'POST' });
export const previewTheme = (org: string, theme: ThemeValues, signal?: AbortSignal) =>
  request<Rendered>(`${settingsPath(org)}/theme/preview`, { method: 'POST', body: { theme }, signal });
export const addAssets = (org: string, items: NewAsset[]) =>
  request<{ added: Asset[] }>(`${settingsPath(org)}/assets`, { method: 'POST', body: { items } });
export const updateAsset = (org: string, id: string, change: { name?: string; kind?: AssetKind; fileId?: string; width?: number; height?: number }) =>
  request<Asset>(`${settingsPath(org)}/assets/${enc(id)}`, { method: 'PUT', body: change });
export const removeAsset = (org: string, id: string) => request<null>(`${settingsPath(org)}/assets/${enc(id)}`, { method: 'DELETE' });
export const setEmailLogo = (org: string, id: string | null) => request<null>(`${settingsPath(org)}/logo`, { method: 'PUT', body: { id } });
export const getPrompts = (org: string) => request<{ prompts: AiPrompt[]; canManage: boolean; maxLength: number }>(`${settingsPath(org)}/prompts`);
export const savePrompt = (org: string, key: string, content: string, version: number) =>
  request<AiPrompt>(`${settingsPath(org)}/prompts/${enc(key)}`, { method: 'PUT', body: { content, version } });
export const resetPrompt = (org: string, key: string) => request<AiPrompt>(`${settingsPath(org)}/prompts/${enc(key)}/reset`, { method: 'POST' });

/** The placeholders `{{ key }}` a text uses, in order, without repeats (the server's rule). */
export function detectVariables(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/\{\{\s*([A-Za-z0-9_][A-Za-z0-9_.-]*)\s*\}\}/g)) if (!out.includes(m[1]!)) out.push(m[1]!);
  return out;
}

/** A name as a slug: "Diwali Offer 2026" → "diwali-offer-2026". */
export function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120).replace(/-+$/, '');
}

export const BRAND_VARS = ['brand_logo_url', 'brand_name', 'footer_note'];
