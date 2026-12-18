/** Stands in for CodeMirror, which jsdom cannot lay out: a plain text box. */
type Props = { label: string; value: string; onChange: (v: string) => void; helperText?: string; readOnly?: boolean };
export const CodeEditor = ({ label, value, onChange, helperText, readOnly }: Props) => (
  <label>
    {label}
    <textarea aria-label={label} value={value} disabled={readOnly} onChange={(e) => onChange(e.target.value)} />
    {helperText && <span>{helperText}</span>}
  </label>
);
