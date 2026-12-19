/** News by email: of one event, or of new events of a kind; and the page that stops it. */
import { errorMessage, Form, FormSelect, FormSubmit, FormText, request, rules, useSchemaForm, y } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Side } from '../common.tsx';
import { useVisit, withKey } from './page.ts';
import { Block, Note, Title, WithEmail } from './parts.tsx';

function NewsForm({ event, proof, email, onDone }: Readonly<{ event: string; proof: string; email: string; onDone: () => void }>) {
  const { api, facts } = useVisit();
  const form = useSchemaForm(y.object({ name: rules.text(200).required('Enter your name.'), category: y.string().default('') }), {
    defaultValues: { name: '', category: '' },
    onSubmit: async (v) => {
      await request(`${api}/follow`, { method: 'POST', body: { ...v, event, proof } });
      onDone();
    },
  });
  return (
    <Form form={form} label="News">
      <Typography>News goes to <strong>{email}</strong>. Every message has a link to stop it.</Typography>
      <Side>
        <FormText name="name" label="Your name" required autoComplete="name" />
        {!event && facts.eventCategories.length > 0 && <FormSelect name="category" label="About" none="Every event" options={facts.eventCategories} />}
      </Side>
      <div><FormSubmit busyLabel="Saving…">Keep me posted</FormSubmit></div>
    </Form>
  );
}

export function Follow({ event = '' }: Readonly<{ event?: string }>) {
  const [step, setStep] = useState<'closed' | 'open' | 'done'>('closed');
  return (
    <Block title="News">
      {step === 'closed' && <div><Button variant="outlined" color="inherit" onClick={() => setStep('open')}>{event ? 'Keep me posted about this event' : 'Tell me about new events'}</Button></div>}
      {step === 'open' && (
        <WithEmail why="Where should we write to? We send a code to see that the address is yours.">
          {(shown) => <NewsForm event={event} {...shown} onDone={() => setStep('done')} />}
        </WithEmail>
      )}
      {step === 'done' && <Note text={event ? 'We write to you when there is news about this event.' : 'We write to you when there is a new event.'} />}
    </Block>
  );
}

/** `/stop#<key>`, from a message: asks first, because some mail programs open every link by themselves. */
export function StopPage() {
  const { api } = useVisit();
  const key = useLocation().hash.slice(1);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const stop = () => withKey(`${api}/unfollow`, key, {}).then(() => setSaid({ ok: true, text: 'You get no more of these messages.' }), (error: unknown) => setSaid({ ok: false, text: errorMessage(error) }));
  return (
    <>
      <Title>No more news</Title>
      {said && <Alert severity={said.ok ? 'success' : 'error'}>{said.text}</Alert>}
      {!said?.ok && <div><Button variant="contained" color="inherit" onClick={() => void stop()}>Stop these messages</Button></div>}
    </>
  );
}
