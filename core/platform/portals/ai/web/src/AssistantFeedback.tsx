/** Answers people rated: managers read them, say whether they were right, and turn a bad one into an article. */
import { DetailDrawer, FormDialog, SectionHeader, sectionPath, usePortal } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { reviewFeedback, type Counts, type LoggedMessage } from './assistantApi.ts';
import { LoggedQuestion, Paged, Pick, RATING, useFields } from './assistantParts.tsx';
import { commentSchema } from './assistantSchemas.ts';
import { AdminsOnly, count, Rows, useIsAdmin, when, type Col } from './common.tsx';

const REVIEWS: [string, string][] = [['open', 'To look at'], ['accepted', 'Put right'], ['dismissed', 'Nothing to do']];

const COLS: Col<LoggedMessage>[] = [
  { head: 'Asked', cell: (m) => when(m.askedAt) },
  { head: 'Person', cell: (m) => m.person },
  { head: 'Rating', cell: (m) => RATING[m.rating] },
  { head: 'Question', maxWidth: 320, cell: (m) => m.question },
  { head: 'Comment', maxWidth: 320, cell: (m) => m.comment || '—' },
];

function ReviewDialog({ message, review, onDone, onClose }: Readonly<{ message: LoggedMessage; review: string; onDone: () => void; onClose: () => void }>) {
  const { org } = usePortal();
  const f = useFields({ comment: message.reviewNote }, commentSchema);
  return (
    <FormDialog
      title={REVIEWS.find(([k]) => k === review)![1]} onClose={onClose} onFieldErrors={f.setErrors}
      onSubmit={async () => {
        const v = f.checked();
        if (!v) return;
        await reviewFeedback(org.slug, message.id, review, v.comment);
        onDone();
      }}
    >
      {f.text('comment', 'Note for the other admins (optional)', { rows: 3 })}
    </FormDialog>
  );
}

function Feedback() {
  const { org } = usePortal();
  const [review, setReview] = useState('open');
  const [rating, setRating] = useState('');
  const [open, setOpen] = useState<LoggedMessage | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const done = () => {
    setTo(null);
    setOpen(null);
    setTick((n) => n + 1);
  };
  return (
    <>
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
        <Pick label="Show" value={review} onChange={setReview} options={REVIEWS} />
        <Pick label="Rating" value={rating} onChange={setRating} options={[['down', 'Not helpful'], ['up', 'Helpful']]} all="Every rating" />
      </Stack>
      <Paged<LoggedMessage, Counts> key={tick} part="feedback" values={{ review, rating }}>
        {(page) => (
          <>
            <Typography variant="caption" color="text.secondary">{REVIEWS.map(([k, l]) => `${l}: ${count(page.counts[k])}`).join(' · ')}</Typography>
            <Rows label="Rated answers" rows={page.items} cols={COLS} id={(m) => m.id} empty="No rated answers here." onOpen={setOpen} />
          </>
        )}
      </Paged>
      {open && (
        <DetailDrawer
          open onClose={() => setOpen(null)} title="Rated answer" subtitle={`${open.person}, ${when(open.askedAt)}`}
          footer={(
            <>
              <Button color="inherit" component={Link} to={`${sectionPath(org.slug, 'assistant-knowledge')}?draft=${encodeURIComponent((open.question ?? '').slice(0, 200))}`}>Write an article about it</Button>
              {REVIEWS.filter(([k]) => k !== open.review).map(([k, l]) => <Button key={k} variant="outlined" color="inherit" onClick={() => setTo(k)}>{l}</Button>)}
            </>
          )}
        >
          <LoggedQuestion message={open} />
        </DetailDrawer>
      )}
      {open && to && <ReviewDialog message={open} review={to} onClose={() => setTo(null)} onDone={done} />}
    </>
  );
}

export function AssistantFeedback({ title }: Readonly<{ title: string }>) {
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Answers people called helpful or not. They were told that you read the question and the answer; passwords and numbers are hidden." />
      {useIsAdmin() ? <Feedback /> : <AdminsOnly what="feedback about the assistant" />}
    </Stack>
  );
}
