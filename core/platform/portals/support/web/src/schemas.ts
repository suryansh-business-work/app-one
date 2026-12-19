/**
 * The forms' rules: the same limits and messages the Support server checks, so a request it would refuse is caught
 * here first.
 */
import { dates, rules, y, type FileValue } from '@dashapp/platform-ui';

const CHOOSE = 'Choose one of the options';
const { text, email } = rules;
const flag = y.boolean().default(false);
/** The box only robots fill (`Trap`). */
const website = y.string();
const files = y.array(y.mixed<FileValue>().defined()).default([]);

export const ticketSchema = y.object({
  subject: text(200).required('Subject is required'),
  customer: text(200),
  email: email(),
  phone: text(40),
  channel: text(),
  category: text().required(CHOOSE),
  priority: text().required(CHOOSE),
  description: text(10000).required('Message is required'),
  assignee: email(),
  attachments: files,
});

/** One change for many tickets; what stays empty is left as it is. */
export const changeSchema = y.object({ status: text(), priority: text(), assignee: text() });

/** A message: text, files or both. */
export const replySchema = (nothing = 'Reply text is required') => y.object({
  body: text(10000).test('something', nothing, (body, { parent }) => Boolean(body || parent.attachments?.length)),
  attachments: files,
});

export const reasonSchema = y.object({ reason: text(500) });
export const paymentSchema = y.object({ reference: text(120) });

/** 1 to 5 and a comment. */
export const feedbackSchema = (unrated: string) => y.object({ rating: rules.whole(1, 5, unrated), comment: text(1000) });

/** Who a chat's visitor is. */
export const visitorSchema = y.object({ visitor: text(120).required("Enter the visitor's name"), email: email(), phone: text(40) });

/** A chat a visitor starts: only the message is needed. */
export const startChatSchema = y.object({ visitor: text(120), email: email(), message: text(2000).required('Write a message'), website });

/** The address a customer's list of tickets goes to. */
export const myTicketsSchema = y.object({ email: email().required('Enter your email'), website });

/** Where a transcript goes. */
export const transcriptSchema = y.object({ to: email().required('Enter a valid email address') });

/** A new ticket from a customer's own page. */
export const customerTicketSchema = y.object({ subject: text(200).required('Subject is required'), description: text(10000).required('Message is required') });

const digits = (v: string) => v.replace(/\D/g, '').length;
/** An urgent alert: a way to reach the person, and little else. */
export const urgentSchema = y.object({
  name: text(120),
  phone: text()
    .test('phone', 'Enter a valid phone number', (v) => !v || digits(v) >= 6)
    .test('reach', 'Enter a phone number, so we can reach you', (v, { parent }) => Boolean(v || parent.email)),
  email: email(),
  message: text(1000),
  place: text(300),
  website,
});

export const resolutionSchema = y.object({ resolution: text(2000).required('Write how it ended') });

/** A question from the public help page. */
export const questionSchema = y.object({ question: text(500).required('Question is required').min(5), email: email(), website });

export const callbackSchema = y.object({
  name: text(200).required("Enter the customer's name"),
  phone: text(40).required('No phone number to call'),
  email: email(),
  reason: text(500),
  preferredTime: text(),
  website,
});

const MINUTES = 'Enter the minutes, more than 0';
/** The call outcome: minutes may be blank; a number must be more than 0. */
export const outcomeSchema = y.object({
  durationMinutes: y.number().typeError(MINUTES).moreThan(0, MINUTES).nullable().default(null),
  conclusion: text(1000),
});

export const faqSchema = y.object({
  question: text(500).required('Question is required'),
  answer: text(10000).required('Answer is required'),
  category: text().required(CHOOSE),
  active: flag,
});

/** The Report a Problem form, with the minimum length the Settings page sets. */
export const problemSchema = (minLength: number) => y.object({
  reporter: text(200).required('Say who reported it'),
  email: email(),
  category: text().required('Pick a category'),
  message: text(5000).min(minLength, `Please write at least ${minLength} characters`),
  platform: y.string(),
  website,
});

export const ruleSchema = y.object({
  name: text(200).required('Name this rule'),
  event: text().required('Choose when it alerts'),
  channel: text(),
  destination: text().required('Say where it goes'),
  active: flag,
});

export const VIDEO_FORMATS = ['mp4', 'mov', 'webm', 'm4v'] as const;
export const MAX_LEARNING_SECONDS = 900;

/** A learning's fixed checks; the Settings rules (length window, formats, required parts) are the server's to apply. */
export const learningSchema = y.object({
  title: text(120).required('Give the learning a title'),
  description: text(2000),
  topic: text().required('Pick a topic'),
  language: text(),
  videoUrl: text(2000).required('Add the video link').matches(/^https:\/\/[^\s]+$/i, 'The video must be an https link'),
  durationSec: rules.whole(0, MAX_LEARNING_SECONDS, `Use a whole number of seconds from 0 to ${MAX_LEARNING_SECONDS}`).default(0),
  status: y.string().oneOf(['draft', 'published']).default('draft'),
  sortOrder: rules.whole(0, 9999, 'Use a whole number from 0 to 9999').default(0),
  thumbnail: files,
});

export const mailboxSchema = y.object({ mailbox: email().required('Enter a valid email address'), displayName: rules.textOrNull() });

export const TICKET_TOKEN = '{{ticket_no}}';
const hours = () => rules.whole(1, 720, 'Use a whole number of hours from 1 to 720');

/** What a mailbox does with a new email. */
export const mailRuleSchema = y.object({
  active: flag,
  fromInbox: flag,
  ticketType: text(),
  replyTemplate: text(5000).required('Write the reply')
    .matches(/\{\{ticket_no\}\}/, 'The reply message must include {{ticket_no}} — it is the reference the sender quotes back.'),
  aiEnabled: flag,
  slaMinHours: hours(),
  slaMaxHours: hours().test('order', 'The longest time cannot be shorter than the shortest', (max, { parent }) => !(max < parent.slaMinHours)),
});

/** Rules that sort the ticket of an email by its words, typed in one box with commas between them. */
export const wordRulesSchema = y.object({
  rules: y.array(y.object({
    words: y.array(y.string().defined().max(60, 'Use at most 60 characters for a word'))
      .transform((_, typed) => String(typed).split(',').map((w) => w.trim()).filter(Boolean))
      .min(1, 'Add a word to look for').max(30, 'Use at most 30 words').default([]),
    category: text().test('does', 'Choose a category, a priority or a colleague', (v, { parent }) => Boolean(v || parent.priority || parent.assignee)),
    priority: text(),
    assignee: text(),
  })).max(20, 'Use at most 20 rules').default([]),
});

const day = () => rules.day().required('Pick the first and last day');
/** The days the insights cover. */
export const windowSchema = y.object({
  from: day(),
  to: day()
    .test('order', 'The window ends before it starts.', (to, { parent }) => to >= parent.from)
    .test('length', 'Pick at most 366 days.', (to, { parent }) => dates.calendarDays(parent.from, to) <= 366),
});

const SLA = 'Use more than 0 and at most 720 hours';
const slaHours = () => y.number().typeError(SLA).required(SLA).moreThan(0, SLA).max(720, SLA);
const whole = (min: number, max: number) => rules.whole(min, max, `Use a whole number from ${min} to ${max}`);

export const settingsSchema = y.object({
  slaUrgentHours: slaHours(),
  slaHighHours: slaHours(),
  slaMediumHours: slaHours(),
  slaLowHours: slaHours(),
  reopenDays: whole(0, 30),
  utcOffsetMinutes: whole(-720, 840),
  customerWhatsapp: flag,
  publicHelp: flag,
  callbackAiCheck: flag,
  helpExtras: y.array(y.string().defined()).default([]),
  chatWelcome: text(300),
  chatAi: flag,
  problemCategories: y.array(y.object({ key: y.string(), label: text(), active: flag }))
    .transform((rows: Array<{ label: string }>) => rows.filter((row) => row.label))
    .min(1, 'Keep at least one category').default([]),
  problemQuestion: text(500),
  problemHint: text(500),
  problemMinLength: whole(1, 5000),
  problemScreenshots: flag,
  problemMaxScreenshots: whole(1, 10),
  learningMaxVideoMb: whole(1, 300),
  learningFormats: y.array(y.string().defined()).min(1, 'Allow at least one video format').default([]),
  learningMinSeconds: whole(0, MAX_LEARNING_SECONDS)
    .test('order', 'The shortest length cannot be more than the longest', (min, { parent }) => !(min > parent.learningMaxSeconds)),
  learningMaxSeconds: whole(1, MAX_LEARNING_SECONDS),
  learningThumbnail: flag,
  learningDescription: flag,
  learningVertical: flag,
  learningComments: flag,
  learningShare: flag,
  learningDownload: flag,
  learningSave: flag,
  learningRating: flag,
  learningInsights: flag,
});
