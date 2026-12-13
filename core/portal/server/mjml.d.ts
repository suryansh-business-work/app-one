/** mjml 5 ships no types (and @types/mjml describes mjml 4): the part the super-admin uses. */
declare module 'mjml' {
  export type MjmlError = { line: number; message: string; tagName: string; formattedMessage: string };
  export type MjmlOutput = { html: string; errors: MjmlError[] };
  export default function mjml2html(mjml: string, options?: { validationLevel?: 'strict' | 'soft' | 'skip'; minify?: boolean }): Promise<MjmlOutput>;
}
