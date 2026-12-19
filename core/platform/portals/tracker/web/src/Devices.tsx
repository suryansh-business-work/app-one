/** The computers with the app, as they introduced themselves. */
import {
  Card, type DataColumn, DataTable, DetailDrawer, errorMessage, KeyValues, notifyError, notifySuccess, numberText, PartsChart, relativeText, Stat, StatusChip, t, tn, useApi, useConfirm, usePortal,
} from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { useState } from 'react';
import { api, removeDevice, type Device } from './api.ts';
import { Frame, Loaded, MINUTE, moment, STATE, StateOf, useFresh, word } from './common.tsx';

type Devices = { devices: Device[]; newest: string | null };

const kind = (d: Device) => d.osName || d.platform;
const system = (d: Device) => [kind(d), d.osVersion].filter(Boolean).join(' ');
const owner = (d: Device) => d.person ?? d.email;
/** A clock that is off by less than this is right enough: every call corrects it. */
const CLOCK_OFF = 2 * MINUTE;

function clockText(d: Device): string {
  const off = Math.abs(d.clockOffsetMs);
  return off < CLOCK_OFF ? t('Right') : tn(Math.round(off / MINUTE), 'Wrong by {{count}} minute; corrected', 'Wrong by {{count}} minutes; corrected');
}
const isOld = (d: Device, newest: string | null) => newest !== null && d.appVersion !== newest;
function Version({ device, newest }: Readonly<{ device: Device; newest: string | null }>) {
  return isOld(device, newest) ? <StatusChip tone="warn" label={t('{{version}}, not the newest', { version: device.appVersion })} /> : <>{device.appVersion}</>;
}

function Panel({ device: d, newest, onClose, onRemove }: Readonly<{ device: Device; newest: string | null; onClose: () => void; onRemove: () => void }>) {
  return (
    <DetailDrawer open onClose={onClose} title={d.name} subtitle={owner(d)} footer={<Button color="error" onClick={onRemove}>{t('Sign out')}</Button>}>
      <KeyValues items={[
        [t('Person'), owner(d)], [t('State'), <StateOf key="state" online={d.online} state={d.state} />],
        [t('System'), system(d)], [t('Processor type'), d.arch], [t('Processor'), d.cpuModel],
        [t('Memory'), d.memoryMb && t('{{n}} GB', { n: numberText(Math.round(d.memoryMb / 1024)) })],
        [t('Screens'), [d.screens && numberText(d.screens), d.resolution].filter(Boolean).join(' · ')], [t('App version'), <Version key="version" device={d} newest={newest} />],
        [t('Time zone'), d.timeZone], [t('Clock'), clockText(d)], [t('Connected since'), moment(d.createdAt)], [t('Last heard of'), moment(d.lastSeenAt)],
        [t('Still to send'), d.waiting > 0 ? tn(d.waiting, '{{count}} item', '{{count}} items') : t('Nothing')],
      ]} />
    </DetailDrawer>
  );
}

function Counts({ devices, newest }: Readonly<Devices>) {
  const systems = [...new Set(devices.map(kind))].map((label) => ({ label, value: devices.filter((d) => kind(d) === label).length }));
  return (
    <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { md: '1fr 1fr 2fr' }, alignItems: 'start' }}>
      <Stat label={t('Online now')} value={numberText(devices.filter((d) => d.online).length)} hint={tn(devices.length, 'of {{count}} computer', 'of {{count}} computers')} />
      <Stat label={t('Not on the newest version')} value={numberText(devices.filter((d) => isOld(d, newest)).length)} hint={newest ? t('The newest is {{version}}', { version: newest }) : undefined} />
      <Card><PartsChart title={t('Systems')} parts={systems} /></Card>
    </Box>
  );
}

function List() {
  const { org } = usePortal();
  const confirm = useConfirm();
  const state = useApi<Devices>(api(org.slug, 'devices'));
  useFresh(['tracker'], state.reload);
  const [open, setOpen] = useState<string | null>(null);
  const remove = async (d: Device) => {
    if (!await confirm({ title: t('Sign “{{name}}” out?', { name: d.name }), message: t('The app on it stops at once. Time it did not send yet is lost.'), confirmLabel: t('Sign out'), destructive: true })) return;
    try {
      await removeDevice(org.slug, d.id);
      notifySuccess(t('The computer was signed out.'));
      setOpen(null);
      state.reload();
    } catch (e) {
      notifyError(errorMessage(e));
    }
  };
  const columns = (newest: string | null): DataColumn<Device>[] => [
    { field: 'person', header: t('Person'), hideable: false, minWidth: 140, value: owner },
    { field: 'name', header: t('Computer'), minWidth: 140 },
    { field: 'state', header: t('State'), value: (d) => word(STATE, d.online ? d.state : 'offline')[0], render: (d) => <StateOf online={d.online} state={d.state} /> },
    { field: 'system', header: t('System'), value: system },
    { field: 'appVersion', header: t('App version'), render: (d) => <Version device={d} newest={newest} /> },
    { field: 'lastSeenAt', header: t('Last heard of'), type: 'number', filterable: false, render: (d) => relativeText(new Date(d.lastSeenAt)), exportValue: (d) => moment(d.lastSeenAt) },
    { field: 'waiting', header: t('Still to send'), type: 'number', align: 'right', hidden: true },
  ];
  return (
    <Loaded state={state}>{({ devices, newest }) => {
      const chosen = devices.find((d) => d.id === open);
      return (
        <Stack spacing={2}>
          {devices.length > 0 && <Counts devices={devices} newest={newest} />}
          <DataTable
            tableId="tracker-devices" ariaLabel={t('Computers')} columns={columns(newest)} rows={devices} getRowId={(d) => d.id} rowLabel={(d) => `${d.name}, ${owner(d)}`} onRowClick={(d) => setOpen(d.id)}
            emptyText={t('No computer is connected yet. People find the app under “Get the app”.')}
          />
          {chosen && <Panel device={chosen} newest={newest} onClose={() => setOpen(null)} onRemove={() => void remove(chosen)} />}
        </Stack>
      );
    }}</Loaded>
  );
}

export function Devices({ title }: Readonly<{ title: string }>) {
  return <Frame title={title} need="lead" description={t('The computers people signed in with, and whether the app on them is up to date.')}>{() => <List />}</Frame>;
}
