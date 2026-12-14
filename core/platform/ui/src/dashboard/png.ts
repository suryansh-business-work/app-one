import { downloadBlob } from '../table/model.ts';

/** A file name made safe for downloads: "Leads by stage" to "leads-by-stage". */
export const fileSlug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'chart';

/**
 * Saves an element (a chart, a widget, a whole dashboard) as a PNG at twice the screen resolution. The screenshot
 * library loads only when someone downloads.
 */
export async function downloadPng(node: HTMLElement, name: string, background: string): Promise<void> {
  const { domToBlob } = await import('modern-screenshot');
  const blob = await domToBlob(node, { scale: 2, backgroundColor: background, type: 'image/png' });
  downloadBlob(blob, `${fileSlug(name)}.png`);
}
