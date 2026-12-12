import Search from '@mui/icons-material/Search';
import { Box, Chip, InputAdornment, Stack, TextField, Typography } from '@mui/material';
import { useMemo, useState } from 'react';
import { catalogFor, CATEGORIES, envKeysFor, getDef, type Category } from '../../../server/catalog/index.ts';
import type { IntegrationState } from '../../../server/integrations.ts';
import { effectiveEnv, type Target } from './api.ts';
import { ConfigureDialog } from './ConfigureDialog.tsx';
import { IntegrationTile } from './IntegrationTile.tsx';

/** `only` limits the grid to some integrations, for example the ones a portal manages. */
type Props = Readonly<{ target: Target; states: IntegrationState[]; onChange: (state: IntegrationState) => void; only?: readonly string[] }>;

/** Searchable, category-filtered grid of integration tiles with a shared configure dialog. */
export function IntegrationGrid({ target, states: allStates, onChange, only }: Props) {
  const states = only ? allStates.filter((state) => only.includes(state.id)) : allStates;
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<Category | 'all'>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const defs = catalogFor(target.scope).filter((def) => !only || only.includes(def.id));
  const open = openId ? getDef(openId) : undefined;
  const openState = states.find((state) => state.id === openId);

  const stats = useMemo(() => {
    const enabled = states.filter((s) => s.enabled);
    const failing = enabled.filter((s) => {
      const def = getDef(s.id);
      return def ? envKeysFor(def).some((env) => effectiveEnv(s, env).view?.lastTest?.level === 'error') : false;
    });
    return { enabled: enabled.length, failing: failing.length };
  }, [states]);

  const visible = defs.filter((def) => (category === 'all' || def.category === category)
    && `${def.name} ${def.description} ${def.category}`.toLowerCase().includes(query.trim().toLowerCase()));
  const categories = CATEGORIES.filter((c) => defs.some((def) => def.category === c));

  return (
    <Stack spacing={2}>
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ alignItems: { md: 'center' } }}>
        <TextField placeholder="Search integrations" value={query} onChange={(event) => setQuery(event.target.value)} sx={{ minWidth: 260 }}
          slotProps={{ htmlInput: { 'aria-label': 'Search integrations' }, input: { startAdornment: <InputAdornment position="start"><Search fontSize="small" /></InputAdornment> } }} />
        <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', gap: 0.75, flexGrow: 1 }}>
          <Chip label="All" color={category === 'all' ? 'primary' : 'default'} onClick={() => setCategory('all')} />
          {categories.map((c) => <Chip key={c} label={c} color={category === c ? 'primary' : 'default'} onClick={() => setCategory(c)} />)}
        </Stack>
        <Typography variant="body2" color="text.secondary" sx={{ flexShrink: 0 }}>
          {stats.enabled} of {defs.length} enabled{stats.failing ? ` · ${stats.failing} failing` : ''}
        </Typography>
      </Stack>
      {visible.length === 0 && <Typography color="text.secondary">No integrations match.</Typography>}
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 2 }}>
        {visible.map((def) => {
          const state = states.find((s) => s.id === def.id);
          return state ? <IntegrationTile key={def.id} def={def} target={target} state={state} onChange={onChange} onConfigure={() => setOpenId(def.id)} /> : null;
        })}
      </Box>
      {open && openState && <ConfigureDialog def={open} target={target} state={openState} onChange={onChange} onClose={() => setOpenId(null)} />}
    </Stack>
  );
}
