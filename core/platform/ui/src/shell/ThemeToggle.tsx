import Check from '@mui/icons-material/Check';
import DensitySmall from '@mui/icons-material/DensitySmall';
import DarkMode from '@mui/icons-material/DarkModeOutlined';
import LightMode from '@mui/icons-material/LightModeOutlined';
import SystemMode from '@mui/icons-material/SettingsBrightnessOutlined';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Tooltip from '@mui/material/Tooltip';
import { useState } from 'react';
import { msg, t } from '../i18n/texts.ts';
import { useColorMode, type ColorChoice } from '../colorMode.tsx';

const CHOICES: ReadonlyArray<{ value: ColorChoice; label: string; Icon: typeof LightMode }> = [
  { value: 'system', label: msg('System'), Icon: SystemMode },
  { value: 'light', label: msg('Light'), Icon: LightMode },
  { value: 'dark', label: msg('Dark'), Icon: DarkMode },
];

const MODES = { light: msg('light'), dark: msg('dark') } as const;

/** Header button: System, Light or Dark, and Compact for smaller spacing. Shows the mode in use. */
export function ThemeToggle() {
  const { choice, mode, setChoice, density, setDensity } = useColorMode();
  const compact = density === 'compact';
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const current = CHOICES.find((c) => c.value === choice)!;
  const Icon = mode === 'dark' ? DarkMode : LightMode;
  const label = choice === 'system' ? t('Theme: System ({{mode}})', { mode: t(MODES[mode]) }) : t('Theme: {{choice}}', { choice: t(current.label) });
  return (
    <>
      <Tooltip title={label}>
        <IconButton aria-label={label} aria-haspopup="menu" aria-expanded={!!anchor} onClick={(event) => setAnchor(event.currentTarget)}>
          <Icon fontSize="small" />
        </IconButton>
      </Tooltip>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
        {CHOICES.map(({ value, label: text, Icon: ChoiceIcon }) => (
          <MenuItem
            key={value}
            role="menuitemradio"
            aria-checked={choice === value}
            selected={choice === value}
            onClick={() => { setChoice(value); setAnchor(null); }}
          >
            <ListItemIcon><ChoiceIcon fontSize="small" /></ListItemIcon>
            <ListItemText>{t(text)}</ListItemText>
            {choice === value && <Check fontSize="small" sx={{ ml: 1.5 }} aria-hidden />}
          </MenuItem>
        ))}
        <Divider />
        <MenuItem role="menuitemcheckbox" aria-checked={compact} selected={compact} onClick={() => { setDensity(compact ? 'comfortable' : 'compact'); setAnchor(null); }}>
          <ListItemIcon><DensitySmall fontSize="small" /></ListItemIcon>
          <ListItemText>{t('Compact')}</ListItemText>
          {compact && <Check fontSize="small" sx={{ ml: 1.5 }} aria-hidden />}
        </MenuItem>
      </Menu>
    </>
  );
}
