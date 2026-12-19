/** The form of an event, also of one that repeats: what, when, how many, the price and its rules. */
import {
  Card, Form, FormCheckboxes, FormDate, FormDateTime, FormFile, FormMoney, FormNumber, FormSelect, FormSubmit, FormSwitch, FormText, msg, rules, useChoices, usePortal, useSchemaForm, y,
  type FileValue,
} from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import type { Plan, Rule } from '../api.ts';
import { Side, useOptions } from '../common.tsx';

const WEEK = [['mon', 'Monday'], ['tue', 'Tuesday'], ['wed', 'Wednesday'], ['thu', 'Thursday'], ['fri', 'Friday'], ['sat', 'Saturday'], ['sun', 'Sunday']].map(([value, label]) => ({ value: value!, label: label! }));
const PAYMENT = [{ value: 'none', label: 'No payment' }, { value: 'at-visit', label: 'Pay at the visit' }, { value: 'before', label: 'Pay before, or the place goes back' }];
const EVERY = [{ value: '', label: 'Only once' }, { value: 'day', label: 'Every day' }, { value: 'week', label: 'Every week' }, { value: 'month', label: 'Every month' }];

export const eventSchema = y.object({
  title: rules.text(200).required('Give it a title.'),
  category: y.string().default(''),
  description: rules.text(8000),
  picture: y.mixed<FileValue[]>().required(),
  start: y.string().required('Choose when it starts.'),
  minutes: rules.whole(5, 20_160),
  place: y.string().default(''), leader: y.string().default(''), room: y.string().default(''),
  link: rules.url(),
  seats: rules.whole(1, 100_000),
  minGuests: rules.whole(0, 100_000)
    .test('fits', msg('Not more than there are places.'), (least, { parent }) => !(least > (parent as Plan).seats)),
  maxGuests: rules.whole(1, 100),
  price: rules.money().required('Enter 0 when it is free.'),
  payment: y.string().required(),
  closesHours: rules.whole(0, 2160),
  policy: y.string().default(''),
  questions: rules.text(1000), prepare: rules.text(2000),
  public: y.boolean().required(),
  every: y.string().default(''),
  interval: rules.whole(1, 52),
  weekdays: y.array(y.string().required()).required(),
  until: rules.day().when('start', ([start], s) => s.test('after', msg('Use a day after the first one.'), (day) => !day || day >= String(start).slice(0, 10))),
});

const NEW = {
  title: '', category: '', description: '', start: '', minutes: 60, place: '', leader: '', room: '', link: '', seats: 10, minGuests: 0, maxGuests: 4, price: 0, payment: 'at-visit', closesHours: 0, policy: '',
  questions: '', prepare: '', public: true,
};

type Props = Readonly<{
  plan?: Plan;
  picture?: FileValue;
  /** Asks whether it repeats. */
  repeats?: boolean;
  submit: string;
  onSave: (plan: Plan, rule: Rule | null) => Promise<unknown>;
  onCancel: () => void;
}>;

export function EventForm({ plan, picture, repeats = false, submit, onSave, onCancel }: Props) {
  const { definition } = usePortal();
  const image = definition.modules.find((m) => m.id === 'events')!.fields.find((f) => f.key === 'image')!;
  const categories = useChoices('events', 'category');
  const places = useOptions('places', { active: 'true' });
  const leaders = useOptions('resources', { kind: 'person', active: 'true' });
  const rooms = useOptions('resources', { kind: 'room', active: 'true' });
  const policies = useOptions('policies');
  const { image: _, ...known } = plan ?? { ...NEW, image: '' };
  const text = (n: number) => String(n);
  const form = useSchemaForm(eventSchema, {
    defaultValues: {
      ...known, minutes: text(known.minutes), seats: text(known.seats), minGuests: text(known.minGuests), maxGuests: text(known.maxGuests), price: text(known.price), closesHours: text(known.closesHours),
      picture: picture ? [picture] : [], every: '', interval: '1', weekdays: [] as string[], until: '',
    },
    onSubmit: async ({ picture: files, every, interval, weekdays, until, ...rest }) => {
      const rule = every ? { every, interval, weekdays: every === 'week' ? weekdays : [], until } : null;
      await onSave({ ...rest, image: files[0]?.id ?? '' }, rule);
    },
  });
  const [every, online] = form.watch(['every', 'link']);
  return (
    <Form form={form} label={submit}>
      <Card title="What">
        <Stack spacing={2}>
          <Side>
            <FormText name="title" label="Title" required />
            <FormSelect name="category" label="Category" none="No category" options={categories.offered(known.category)} />
          </Side>
          <FormText name="description" label="Description" multiline minRows={4} />
          <FormFile name="picture" label="Picture" accept={image.accept} maxSizeMb={image.maxSizeMb} />
        </Stack>
      </Card>
      <Card title="When and where">
        <Stack spacing={2}>
          <Side>
            <FormDateTime name="start" label="Starts" required hint="As the clock shows it where it happens." />
            <FormNumber name="minutes" label="How long (minutes)" required />
          </Side>
          {repeats && (
            <Side>
              <FormSelect name="every" label="Repeats" options={EVERY} />
              {every && <FormNumber name="interval" label={`Every how many ${every}s`} required />}
              {every && <FormDate name="until" label="Last day" hint="Empty: it goes on." />}
              {every === 'week' && <FormCheckboxes name="weekdays" label="On these days" hint="None: the weekday of the first one." options={WEEK} />}
            </Side>
          )}
          <Side columns={3}>
            <FormSelect name="place" label="Place" none="No place" options={places} />
            <FormSelect name="leader" label="Led by" none="Nobody" options={leaders} hint="They cannot be booked at that time." />
            <FormSelect name="room" label="Room" none="No room" options={rooms} />
          </Side>
          <FormText name="link" label="Link to join online" type="url" hint={online ? 'Only people whose booking is confirmed get it.' : undefined} />
        </Stack>
      </Card>
      <Card title="Places and price">
        <Stack spacing={2}>
          <Side columns={3}>
            <FormNumber name="seats" label="Places" required />
            <FormNumber name="maxGuests" label="Most people in one booking" required />
            <FormNumber name="minGuests" label="People it needs" required hint="With fewer when booking closes it is cancelled and everyone gets their money back. 0: no such rule." />
            <FormMoney name="price" label="Price per person" required />
            <FormSelect name="payment" label="Payment" options={PAYMENT} />
            <FormNumber name="closesHours" label="Booking closes (hours before)" required />
          </Side>
          <FormSelect name="policy" label="Cancellation rules" none="The standard ones" options={policies} />
        </Stack>
      </Card>
      <Card title="For the people who come">
        <Stack spacing={2}>
          <FormText name="questions" label="Questions to ask" multiline minRows={2} hint="One question on each line. End a line with * when the answer is needed." />
          <FormText name="prepare" label="Good to know" multiline minRows={2} hint="Goes into the confirmation and the reminder." />
          <FormSwitch name="public" label="On the booking page" />
        </Stack>
      </Card>
      <Stack direction="row" sx={{ gap: 1 }}>
        <FormSubmit>{submit}</FormSubmit>
        <Button color="inherit" onClick={onCancel}>Cancel</Button>
      </Stack>
    </Form>
  );
}
