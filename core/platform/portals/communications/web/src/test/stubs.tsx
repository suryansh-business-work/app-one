/** Stand-ins for what jsdom cannot run: CodeMirror (a plain text box) and Chart.js (an empty canvas). */
export const Line = () => <canvas />;
export const Bar = Line;
export const Doughnut = Line;

type Props = { label: string; value: string; onChange?: (v: string) => void; helperText?: string };
export const CodeEditor = ({ label, value, onChange, helperText }: Props) => (
  <label>
    {label}
    <textarea aria-label={label} value={value} onChange={(e) => onChange?.(e.target.value)} />
    {helperText && <span>{helperText}</span>}
  </label>
);
