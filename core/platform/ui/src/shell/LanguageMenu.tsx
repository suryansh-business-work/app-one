import Check from '@mui/icons-material/Check';
import ListItemText from '@mui/material/ListItemText';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import { useContext, useState } from 'react';
import { t } from '../i18n/texts.ts';
import { errorMessage, orgApi, request } from '../api.ts';
import { PortalContext } from '../context.ts';
import { notifyError } from '../feedback/notify.tsx';
import type { SessionOrg } from '../types.ts';

type Props = Readonly<{ org: SessionOrg; anchorEl: HTMLElement | null; onClose: () => void }>;

/**
 * The languages of the open organization. The choice is the person's own and follows them to every portal; "As the
 * organization" gives it back. Every language is named in itself, so people find theirs in a page they cannot read.
 */
export function LanguageMenu({ org, anchorEl, onClose }: Props) {
  const reload = useContext(PortalContext)?.reload;
  const [busy, setBusy] = useState(false);
  const { languages, chosen, default: usual } = org.i18n!;
  const usualName = languages.find((l) => l.code === usual)?.nativeName ?? usual;

  const choose = async (language: string | null) => {
    setBusy(true);
    try {
      await request(`${orgApi(org.slug)}/language`, { method: 'PUT', body: { language } });
      onClose();
      reload?.();
    } catch (err) {
      notifyError(t('Could not change the language: {{message}}', { message: errorMessage(err) }));
    }
    setBusy(false);
  };
  const item = (code: string | null, name: string, hint: string, lang?: string) => (
    <MenuItem key={code ?? ''} role="menuitemradio" aria-checked={chosen === code} selected={chosen === code} disabled={busy} onClick={() => void choose(code)}>
      <ListItemText primary={<span lang={lang}>{name}</span>} secondary={hint} />
      {chosen === code && <Check fontSize="small" sx={{ ml: 1.5 }} aria-hidden />}
    </MenuItem>
  );
  return (
    <Menu
      anchorEl={anchorEl}
      open={!!anchorEl}
      onClose={onClose}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      slotProps={{ list: { 'aria-label': t('Language') }, paper: { variant: 'outlined', sx: { maxHeight: 420 } } }}
    >
      {item(null, t('As the organization'), usualName)}
      {languages.map((l) => item(l.code, l.nativeName, l.name === l.nativeName ? '' : l.name, l.code))}
    </Menu>
  );
}
