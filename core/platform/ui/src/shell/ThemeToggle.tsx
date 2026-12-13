import Check from '@mui/icons-material/Check';
import DarkMode from '@mui/icons-material/DarkModeOutlined';
import LightMode from '@mui/icons-material/LightModeOutlined';
import SystemMode from '@mui/icons-material/SettingsBrightnessOutlined';
import IconButton from '@mui/material/IconButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Tooltip from '@mui/material/Tooltip';
import { useState } from 'react';
import { useColorMode, type ColorChoice } from '../colorMode.tsx';

const CHOICES: ReadonlyArray<{ value: ColorChoice; label: string; Icon: typeof LightMode }> = [
  { value: 'system', label: 'System', Icon: SystemMode },
  { value: 'light', label: 'Light', Icon: LightMode },
  { value: 'dark', label: 'Dark', Icon: DarkMode },
];

/** Header button: System, Light or Dark. Shows the mode in use. */
export function ThemeToggle() {
  const { choice, mode, setChoice } = useColorMode();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const current = CHOICES.find((c) => c.value === choice)!;
  const Icon = mode === 'dark' ? DarkMode : LightMode;
  const label = `Theme: ${current.label}${choice === 'system' ? ` (${mode})` : ''}`;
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
            <ListItemText>{text}</ListItemText>
            {choice === value && <Check fontSize="small" sx={{ ml: 1.5 }} aria-hidden />}
          </MenuItem>
        ))}
      </Menu>
    </>
  );
}
