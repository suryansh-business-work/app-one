/**
 * The frame of every email the super-admin sends, in MJML. Colours follow the dashapp.cloud website
 * (core/dashapp/website/src/styles/base/_tokens.scss). Values typed by people must go through [escapeHtml].
 */
import mjml2html from 'mjml';

export type RenderedMail = { subject: string; html: string; text: string };

export const INK = '#121016';
export const MUTED = '#4f4a58';
export const BORDER = '#e1dee6';
export const ACCENT = '#d10f49';
const PAGE = '#f6f5f8';
const CARD = '#ffffff';

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
}

type Frame = {
  title: string; preview: string;
  /** MJML from here on, already escaped. */
  heading: string; body: string;
  button?: { label: string; url: string };
  /** Small print under the button. */
  note?: string;
  /** More sections of the card. */
  more?: string;
  /** Below the card. */
  footer: string;
};

export function mailFrame({ title, preview, heading, body, button, note, more = '', footer }: Frame): string {
  const e = escapeHtml;
  return `<mjml>
  <mj-head>
    <mj-title>${e(title)}</mj-title>
    <mj-preview>${e(preview)}</mj-preview>
    <mj-attributes>
      <mj-all font-family="Inter, 'Segoe UI', Arial, sans-serif" />
      <mj-text color="${INK}" font-size="15px" line-height="1.6" />
    </mj-attributes>
  </mj-head>
  <mj-body background-color="${PAGE}" width="560px">
    <mj-section padding="28px 0 12px">
      <mj-column>
        <mj-text font-size="24px" font-weight="700" letter-spacing="-0.5px" padding="0 24px">dashapp<span style="color:${ACCENT}">.</span><span style="font-weight:500;color:${MUTED}">cloud</span></mj-text>
      </mj-column>
    </mj-section>
    <mj-wrapper background-color="${CARD}" border="1px solid ${BORDER}" border-radius="14px" padding="8px 0">
      <mj-section padding="16px 8px 0">
        <mj-column>
          <mj-text font-size="20px" font-weight="700">${heading}</mj-text>
          ${body}
          ${button ? `<mj-button href="${e(button.url)}" background-color="${INK}" color="#ffffff" border-radius="999px" font-weight="600" inner-padding="12px 28px" align="left">${e(button.label)}</mj-button>` : ''}
          ${note ? `<mj-text font-size="13px" color="${MUTED}">${note}</mj-text>` : ''}
        </mj-column>
      </mj-section>
      ${more}
    </mj-wrapper>
    <mj-section padding="16px 0 28px">
      <mj-column>
        <mj-text font-size="12px" color="${MUTED}" padding="0 24px">${footer}</mj-text>
      </mj-column>
    </mj-section>
  </mj-body>
</mjml>`;
}

/** The HTML and its plain-text copy; MJML errors (a bug in a template) throw. */
export async function renderMail(subject: string, mjml: string, text: readonly string[]): Promise<RenderedMail> {
  const out = await mjml2html(mjml, { validationLevel: 'strict' });
  if (out.errors.length) throw new Error(`The email template "${subject}" is invalid: ${out.errors.map((x) => x.formattedMessage).join('; ')}`);
  return { subject, html: out.html, text: text.join('\n') };
}
