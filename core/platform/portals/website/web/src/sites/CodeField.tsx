/** A box for code with line numbers, which says where the code is broken while it is written. */
import { CodeEditor, FormField } from '@dashapp/platform-ui';
import { cssProblem, htmlProblem } from './code.ts';

const CHECKS = { css: cssProblem, html: htmlProblem, script: () => null } as const;

type Props = Readonly<{
  label: string; value: string; onChange: (value: string) => void; code: keyof typeof CHECKS; error?: string; help?: string; height?: number; disabled?: boolean;
}>;

export function CodeField({ label, value, onChange, code, error, help, height = 260, disabled = false }: Props) {
  const wrong = CHECKS[code](value) ?? error;
  return <CodeEditor label={label} value={value} onChange={onChange} language={code === 'html' ? 'html' : 'text'} readOnly={disabled} height={height} error={!!wrong} helperText={wrong ?? help} />;
}

/** The same as a field of a form. */
export const FormCode = ({ name, ...props }: Omit<Props, 'value' | 'onChange' | 'error'> & { name: string }) => (
  <FormField<string> name={name}>{({ value, onChange, error }) => <CodeField {...props} value={value} onChange={onChange} error={error} />}</FormField>
);
