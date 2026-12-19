import {
  DetailHero, DetailPage, recordApi, ScoreRing, sectionPath, StatTile, StatusChip, useConfirm, usePortal, type PortalRecord, type TabItem,
} from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import { useEffect, useState } from 'react';
import { deleteRecord, promptAction, promptDays, type PromptDetail as Detail } from './api.ts';
import { count, Loaded, usd, useAct, useCategories, useIsAdmin, when } from './common.tsx';
import { PromptDialog } from './promptForm.tsx';
import { PromptStatus, UsePrompt } from './promptParts.tsx';
import { PromptHistory, PromptOverview, PromptQuality, PromptShare, PromptUse, type PromptTab } from './promptTabs.tsx';

type Open = Readonly<{ onOpen: (id: string | null) => void }>;

/** Copy, open in an AI app, change, copy into the library, put away or delete: what this person may do with the prompt. */
function Actions({ prompt, reload, onOpen }: PromptTab & Open) {
  const { org } = usePortal();
  const admin = useIsAdmin();
  const act = useAct();
  const confirm = useConfirm();
  const [editing, setEditing] = useState(false);
  const change = async (action: string, body: Record<string, unknown>, done: string) => {
    if (await act(() => promptAction(org.slug, prompt.id, action, body), done)) reload();
  };
  const reset = async () => {
    const yes = await confirm({ title: 'Back to the default text?', message: 'The text you have now stays in the history.', confirmLabel: 'Use the default text' });
    if (yes) await change('reset', {}, 'The default text is back.');
  };
  const duplicate = () => act(async () => onOpen((await promptAction(org.slug, prompt.id, 'duplicate')).id), 'Copied into the library.');
  const remove = async () => {
    const yes = await confirm({ title: `Delete ${prompt.title}?`, message: 'It leaves the library for everyone.', confirmLabel: 'Delete', destructive: true });
    if (yes && await act(() => deleteRecord(org.slug, 'prompts', prompt.id), 'Prompt deleted.')) onOpen(null);
  };
  const used = (action: string, target: string) => void promptAction(org.slug, prompt.id, 'events', { action, target }).catch(() => undefined);
  return (
    <UsePrompt text={prompt.prompt} onUse={used}>
      {prompt.canEdit && !prompt.archived && <Button variant="outlined" color="inherit" onClick={() => setEditing(true)}>Edit</Button>}
      <Button color="inherit" onClick={() => void duplicate()}>Duplicate</Button>
      {admin && prompt.edited && <Button color="inherit" onClick={() => void reset()}>Use the default text</Button>}
      {prompt.canEdit && (
        <Button color="inherit" onClick={() => void change('archive', { archived: !prompt.archived }, prompt.archived ? 'The prompt is back as a draft.' : 'The prompt is archived.')}>
          {prompt.archived ? 'Bring back' : 'Archive'}
        </Button>
      )}
      {prompt.kind === 'library' && <Button color="error" onClick={() => void remove()}>Delete</Button>}
      {editing && (
        // The record is read first, so what this page does not show is kept.
        <Loaded<PortalRecord> path={recordApi(org.slug, 'prompts', prompt.id)}>
          {(record) => <PromptDialog record={record} required={prompt.required} onClose={() => setEditing(false)} onDone={() => { setEditing(false); reload(); }} />}
        </Loaded>
      )}
    </UsePrompt>
  );
}

function Page({ prompt, reload, onOpen }: PromptTab & Open) {
  const { org } = usePortal();
  const admin = useIsAdmin();
  const categories = useCategories();
  const tab = { prompt, reload };
  const tabs: TabItem[] = [
    { value: 'prompt', label: 'Prompt', content: <PromptOverview {...tab} /> },
    { value: 'quality', label: 'Quality', content: <PromptQuality {...tab} /> },
    { value: 'history', label: 'History', content: <PromptHistory {...tab} /> },
    { value: 'use', label: 'Use', content: <PromptUse {...tab} /> },
  ];
  if (admin && prompt.kind === 'library') tabs.push({ value: 'share', label: 'Share', content: <PromptShare {...tab} /> });
  return (
    <DetailPage
      backTo={sectionPath(org.slug, 'prompts')} backLabel="All prompts" tabs={tabs} tabsLabel="Prompt sections"
      hero={(
        <DetailHero
          title={prompt.title}
          subtitle={[prompt.kind === 'feature' ? 'Feature prompt' : 'Library prompt', categories.label(prompt.category), prompt.key].filter(Boolean).join(' · ')}
          tags={prompt.tags}
          chips={<><PromptStatus value={prompt.status} />{prompt.edited && <StatusChip label="Edited" tone="info" />}</>}
          aside={prompt.review && <ScoreRing score={prompt.review.score} size={48} label="Quality" />}
          actions={<Actions {...tab} onOpen={onOpen} />}
          stats={(
            <>
              <StatTile label="Tokens" value={`About ${count(prompt.tokens)}`} />
              <StatTile label="Times used" value={count(prompt.hits)} />
              <StatTile label="Best with" value={prompt.model || '—'} />
              <StatTile label="Changed" value={when(prompt.updatedAt)} hint={prompt.updatedBy} />
              {prompt.totals && <StatTile label="Cost in 30 days" value={usd(prompt.totals.costUsd)} hint={`${count(prompt.totals.calls)} calls`} />}
            </>
          )}
        />
      )}
    />
  );
}

/** One prompt on its own page; opening it counts as a view. */
export function PromptDetail({ id, onOpen }: Readonly<{ id: string }> & Open) {
  const { org } = usePortal();
  useEffect(() => {
    promptAction(org.slug, id, 'events', { action: 'view' }).catch(() => undefined);
  }, [org.slug, id]);
  return <Loaded<Detail> path={promptDays(org.slug, id, 30)}>{(prompt, reload) => <Page prompt={prompt} reload={reload} onOpen={onOpen} />}</Loaded>;
}
