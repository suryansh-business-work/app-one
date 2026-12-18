/** Picks a colour for a block: one of the site's own (it follows the design system) or any other. */
import { ColorField } from '@dashapp/platform-ui';
import Stack from '@mui/material/Stack';
import { Choice } from '../common.tsx';

const NAMES = new Set(['black', 'white', 'red', 'green', 'blue', 'yellow', 'orange', 'purple', 'pink', 'brown', 'gray', 'grey', 'transparent', 'currentcolor', 'navy', 'teal', 'olive', 'maroon', 'silver', 'gold']);
/** Does a CSS value name a colour? Enough to know when a swatch makes sense. */
export const isColour = (value: string) =>
  /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value.trim()) || /^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\([^()]*(?:\([^()]*\)[^()]*)*\)$/i.test(value.trim()) || NAMES.has(value.trim().toLowerCase());

/** The colour tokens of a site, read from its CSS: `['--color-primary', '#4f46e5']`. */
export function colourTokens(css: string): Array<readonly [string, string]> {
  const found = new Map<string, string>();
  for (const [, rules] of css.matchAll(/:root\s*\{([^}]*)\}/g)) {
    for (const [, name, value] of rules!.matchAll(/(--[a-z0-9-]{1,60})\s*:\s*([^;]+)/g)) if (isColour(value!)) found.set(name!, value!.trim());
  }
  return [...found];
}

/** "Color primary" from "--color-primary". */
export const tokenName = (token: string) => {
  const words = token.replace(/^--/, '').replace(/-/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export function Colour({ label, value, tokens, onChange }: Readonly<{ label: string; value: string | undefined; tokens: ReadonlyArray<readonly [string, string]>; onChange: (value: string | undefined) => void }>) {
  const own = !!value && !value.startsWith('var(');
  return (
    <Stack spacing={1}>
      <Choice label={label} value={own ? 'own' : value ?? ''} allowEmpty="As the site" onChange={(v) => onChange(v === 'own' ? '#1f2933' : v || undefined)}
        options={[...tokens.map(([name]) => [`var(${name})`, tokenName(name)] as const), ['own', 'Another colour']]} />
      {own && <ColorField label={`${label} code`} value={value} onChange={onChange} />}
    </Stack>
  );
}
