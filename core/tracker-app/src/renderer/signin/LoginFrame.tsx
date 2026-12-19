import { Box, Stack, Typography, useTheme } from '@mui/material';
import type { ReactNode } from 'react';
import { withOpacity } from '../../shared/contrast.ts';
import type { Look } from '../../shared/state.ts';
import { t } from '../../shared/texts.ts';
import { Brand, Mark } from '../kit/Brand.tsx';

/** Two panes from this width on. */
const WIDE = '@media (min-width: 860px)';
const GLASS = {
  light: { color: '#ffffff', title: '#121016', text: '#3a3642', border: 'rgb(255 255 255 / 0.65)' },
  dark: { color: '#121016', title: '#ffffff', text: '#dcd8e2', border: 'rgb(255 255 255 / 0.18)' },
};
const fill = { position: 'absolute', inset: 0, width: '100%', height: '100%' } as const;

type Props = Readonly<{ look: Look | null; title: string; text: string; children: ReactNode; footer: ReactNode }>;

/**
 * The page for people who are not signed in: a picture (or the brand's gradient) with a frosted panel, beside the form,
 * with the look of the organization's own login page. In a narrow window the picture is a band above the form.
 */
export function LoginFrame({ look, title, text, children, footer }: Props) {
  const own = look?.link ? look : null;
  const right = look?.imageRight;
  return (
    <Box
      component="main" id="content"
      sx={{
        minHeight: '100dvh', display: 'grid', gridTemplateRows: 'auto 1fr', gridTemplateColumns: 'minmax(0, 1fr)', bgcolor: 'background.paper',
        [WIDE]: { gridTemplateRows: 'minmax(0, 1fr)', gridTemplateColumns: right ? 'minmax(420px, 1fr) minmax(0, 1.1fr)' : 'minmax(0, 1.1fr) minmax(420px, 1fr)' },
      }}
    >
      <Box sx={{ position: 'relative', overflow: 'hidden', minHeight: 176, p: 1.5, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', [WIDE]: { p: 4, order: right ? 2 : 0 } }}>
        <Picture look={look} />
        <Glass title={look?.panelTitle || own?.name || t('signIn.panelTitle')} text={look?.panelTitle || own ? look!.panelText : t('signIn.panelText')} />
      </Box>
      <Box sx={{ display: 'flex', minWidth: 0, p: 2.5, pt: 3.5, [WIDE]: { p: 5 } }}>
        <Box sx={{ width: '100%', maxWidth: 440, m: 'auto', minWidth: 0 }}>
          <Box sx={{ mb: 4, minHeight: 44, display: 'flex', alignItems: 'center' }}>{own ? <OrganizationMark look={own} /> : <Brand />}</Box>
          <Typography variant="h1" sx={{ fontSize: '1.75rem', [WIDE]: { fontSize: '2rem' } }}>{title}</Typography>
          <Typography sx={{ color: 'text.secondary', mt: 1.25, whiteSpace: 'pre-line' }}>{text}</Typography>
          <Box sx={{ mt: 4 }}>{children}</Box>
          <Stack spacing={1} sx={{ mt: 4, pt: 2, borderTop: 1, borderColor: 'divider' }}>
            {footer}
            {own && <Typography variant="body2" sx={{ color: 'text.secondary' }}>{t('signIn.by')}</Typography>}
          </Stack>
        </Box>
      </Box>
    </Box>
  );
}

/** The picture for the current theme (a dark one falls back to the light one), or a gradient in the brand's colours. */
function Picture({ look }: Readonly<{ look: Look | null }>) {
  const dark = useTheme().palette.mode === 'dark';
  const url = (dark && look?.imageDark) || look?.image;
  const color = look?.brandColor ?? null;
  return (
    <Box sx={{ ...fill, overflow: 'hidden', backgroundColor: color ?? '#2a1266', backgroundImage: gradient(color, dark) }}>
      {url && <Box component="img" src={url} alt={look!.imageAlt} sx={{ ...fill, objectFit: 'cover', display: 'block' }} />}
      {!url && !color && <Box sx={{ display: 'none', position: 'absolute', top: '10%', left: '8%', width: '84%', [WIDE]: { display: 'block' } }}><Mark width="100%" quiet /></Box>}
    </Box>
  );
}

function gradient(color: string | null, dark: boolean): string {
  if (!color) {
    return dark
      ? 'radial-gradient(90% 70% at 10% 0%, #6a3fe0 0%, transparent 62%), radial-gradient(80% 80% at 100% 30%, #8a0f3a 0%, transparent 60%), linear-gradient(160deg, #221052, #14070d)'
      : 'radial-gradient(90% 70% at 10% 0%, #a78bff 0%, transparent 62%), radial-gradient(80% 80% at 100% 25%, #ff7d9f 0%, transparent 60%), linear-gradient(160deg, #5a2fd0, #b80c3f)';
  }
  const mix = (other: string, percent: number) => `color-mix(in oklab, ${color}, ${other} ${percent}%)`;
  return dark ? `linear-gradient(160deg, ${mix('black', 28)}, ${mix('black', 72)})` : `linear-gradient(160deg, ${mix('white', 8)}, ${mix('black', 38)})`;
}

/** Frosted glass over the bottom of the picture; solid for people who asked for less transparency. */
function Glass({ title, text }: Readonly<{ title: string; text: string }>) {
  const glass = GLASS[useTheme().palette.mode];
  const solid = { backgroundColor: glass.color, backdropFilter: 'none' };
  return (
    <Box
      sx={{
        position: 'relative', p: 2, borderRadius: '14px', border: `1px solid ${glass.border}`, color: glass.title, backgroundColor: withOpacity(glass.color, 0.78), backdropFilter: 'blur(18px) saturate(1.4)',
        '@media (prefers-reduced-transparency: reduce)': solid, '@media (prefers-contrast: more)': solid, [WIDE]: { p: 3.5 },
      }}
    >
      <Typography component="p" sx={{ fontSize: '1.1875rem', lineHeight: 1.3, fontWeight: 700, letterSpacing: '-0.01em', [WIDE]: { fontSize: '1.75rem' } }}>{title}</Typography>
      {text && <Typography component="p" sx={{ mt: 0.5, fontSize: '0.9375rem', color: glass.text, [WIDE]: { mt: 1.25, fontSize: '1.0625rem' } }}>{text}</Typography>}
    </Box>
  );
}

/** The organization's logo on white (logos are drawn for it, also in the dark theme), or its name. */
function OrganizationMark({ look: { logo, name } }: Readonly<{ look: Look }>) {
  if (!logo) return <Typography component="p" sx={{ fontWeight: 700, fontSize: '1.25rem' }}>{name}</Typography>;
  return <Box component="img" src={logo} alt={name} sx={{ display: 'block', height: 60, maxWidth: 230, objectFit: 'contain', bgcolor: '#ffffff', borderRadius: 1, p: 0.75, border: 1, borderColor: 'divider' }} />;
}
